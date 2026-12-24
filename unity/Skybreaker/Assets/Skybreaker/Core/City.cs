using System;
using System.Collections.Generic;

namespace Skybreaker
{
    public sealed class BuildingStyle { public string name; public Tint debris; public bool glass; }

    public sealed class Building
    {
        public int id, style, x0, z0, w, d, h, start, end, alive;
        public int[] layerTotal;
        public bool down, queued, meshDirty = true;
        public readonly List<int> loose = new List<int>();
    }

    /// <summary>A part of a building that has broken away. Positions are relative to <see cref="centre"/>.</summary>
    public sealed class Section
    {
        public struct Cell { public F3 at; public byte style, tile; public Tint tint; }
        public Building from;
        public Cell[] cells;
        public F3 centre;
        public bool small;
        // set when the section tips over a hinge instead of dropping straight down
        public bool leans;
        public F3 pivot, dir;
        public float lean;
        public int[] supports;
    }

    public struct Broken { public F3 at; public Building b; public Tint tint; public bool smashed; }

    /// <summary>
    /// The destructible city: a grid of 5 x 4 x 5 m cells grouped into buildings. Knows nothing about rendering:
    /// it reports broken cells and falling sections and marks the buildings whose mesh has to be rebuilt.
    /// </summary>
    public sealed class City
    {
        public int GX, GY, GZ;
        public float CW, CH, Half;
        public BuildingStyle[] styles;
        public readonly List<Building> buildings = new List<Building>();
        public int[] grid;                      // cell index + 1, 0 = empty
        public short[] cx, cy, cz;
        public byte[] tile;                     // 0 wall, 1 ground floor, 2 damaged, 3 other wall
        public byte[] damage;
        public bool[] alive;
        public int[] owner;
        public Tint[] tint;
        public string[] surfaceNames;
        public F3 spawn;
        public float waterLevel;
        public int destroyed;
        /// <summary>Cells broken since the last call; the view turns them into rubble and clears the list.</summary>
        public readonly List<Broken> broken = new List<Broken>();
        public readonly List<int> removed = new List<int>();

        byte[] surface; int SN;
        short[] height; int HN; float HS;
        byte[] tile0;
        readonly Queue<Building> queue = new Queue<Building>();
        int[] visit, bfs; int stamp = 1;
        readonly Random rng = new Random(7);

        public static City Read(byte[] packed)
        {
            var r = new DataReader(packed); r.Expect("SBCITY1");
            var c = new City { GX = r.I32(), GY = r.I32(), GZ = r.I32(), CW = r.F(), CH = r.F() };
            c.Half = c.GX * c.CW / 2;
            c.styles = new BuildingStyle[r.I32()];
            for (int i = 0; i < c.styles.Length; i++) c.styles[i] = new BuildingStyle { name = r.S(), debris = r.Col(), glass = r.U8() == 1 };
            c.grid = new int[c.GX * c.GY * c.GZ];
            var X = new List<short>(); var Y = new List<short>(); var Z = new List<short>(); var T = new List<byte>(); var O = new List<int>(); var K = new List<Tint>();
            for (int n = r.I32(), id = 0; id < n; id++)
            {
                var b = new Building { id = id, style = r.U8(), x0 = r.I16(), z0 = r.I16(), w = r.U8(), d = r.U8(), h = r.U8(), start = X.Count };
                b.layerTotal = new int[b.h];
                for (int k = r.I32(); k > 0; k--)
                {
                    int x = b.x0 + r.U8(), y = r.U8(), z = b.z0 + r.U8();
                    X.Add((short)x); Y.Add((short)y); Z.Add((short)z); T.Add(r.U8()); K.Add(r.Col()); O.Add(id);
                    c.grid[c.Index(x, y, z)] = X.Count; b.layerTotal[y]++;
                }
                b.end = X.Count; b.alive = b.end - b.start; c.buildings.Add(b);
            }
            c.cx = X.ToArray(); c.cy = Y.ToArray(); c.cz = Z.ToArray(); c.tile = T.ToArray(); c.tile0 = T.ToArray(); c.owner = O.ToArray(); c.tint = K.ToArray();
            int N = c.cx.Length; c.alive = new bool[N]; for (int i = 0; i < N; i++) c.alive[i] = true;
            c.damage = new byte[N]; c.visit = new int[N]; c.bfs = new int[N];
            c.SN = r.I32(); c.surfaceNames = new string[r.I32()]; for (int i = 0; i < c.surfaceNames.Length; i++) c.surfaceNames[i] = r.S();
            c.surface = new byte[c.SN * c.SN];
            for (int o = 0; ;) { byte v = r.U8(); if (v == 255) break; for (int k = r.I32(); k > 0; k--) c.surface[o++] = v; }
            c.HN = r.I32(); c.HS = r.F(); c.height = new short[c.HN * c.HN]; for (int i = 0; i < c.height.Length; i++) c.height[i] = r.I16();
            c.waterLevel = r.F(); c.spawn = r.V3();
            return c;
        }

        public int CellCount => cx.Length;
        public int Index(int x, int y, int z) => (y * GZ + z) * GX + x;
        public int ToI(float w) => (int)Math.Floor((w + Half) / CW);
        public int ToY(float y) => (int)Math.Floor(y / CH);
        public float WX(int i) => -Half + (i + .5f) * CW;
        public float WY(int i) => (i + .5f) * CH;
        public F3 Centre(int i) => new F3(WX(cx[i]), WY(cy[i]), WX(cz[i]));
        /// <summary>Cell index at grid coordinates, or -1.</summary>
        public int At(int x, int y, int z) => x < 0 || y < 0 || z < 0 || x >= GX || y >= GY || z >= GZ ? -1 : grid[Index(x, y, z)] - 1;
        public int CellAt(F3 p) => At(ToI(p.x), ToY(p.y), ToI(p.z));

        /* ---------- ground ---------- */
        public string SurfaceAt(float x, float z)
        {
            int i = (int)Math.Floor(x + Half), j = (int)Math.Floor(z + Half);
            return i < 0 || j < 0 || i >= SN || j >= SN ? "void" : surfaceNames[surface[j * SN + i]];
        }
        public bool IsWater(float x, float z)
        {
            int i = (int)Math.Floor(x + Half), j = (int)Math.Floor(z + Half);
            if (i >= 0 && j >= 0 && i < SN && j < SN) return surfaceNames[surface[j * SN + i]] == "water";
            return z > Half;    // open sea beyond the southern edge
        }
        public float GroundHeight(float x, float z)
        {
            float u = (x + Half) / HS, v = (z + Half) / HS;
            if (u < 0 || v < 0 || u >= HN - 1 || v >= HN - 1) return IsWater(x, z) ? waterLevel - 5 : 0;
            int i = (int)u, j = (int)v; u -= i; v -= j;
            float a = height[j * HN + i] * (1 - u) + height[j * HN + i + 1] * u, b = height[(j + 1) * HN + i] * (1 - u) + height[(j + 1) * HN + i + 1] * u;
            float g = (a * (1 - v) + b * v) * .01f;
            string s = SurfaceAt(x, z);
            return s == "water" || s == "sand" ? g : 0;    // streets are level; only the beach and the sea floor are not
        }
        /// <summary>Height of what is under the feet: a roof within <paramref name="depth"/> cells below, else the ground or water surface.</summary>
        public float Support(float x, float z, float feet, int depth, out bool water)
        {
            int ix = ToI(x), iz = ToI(z), iy = Math.Min(GY - 1, ToY(feet + .5f));
            water = false;
            for (int k = 0; k < depth && iy >= 0; k++, iy--) if (At(ix, iy, iz) >= 0) return (iy + 1) * CH;
            water = IsWater(x, z);
            return water ? waterLevel : GroundHeight(x, z);
        }

        /* ---------- damage ---------- */
        static readonly int[] NX = { 1, -1, 0, 0, 0, 0 }, NY = { 0, 0, 1, -1, 0, 0 }, NZ = { 0, 0, 0, 0, 1, -1 };

        void Queue(Building b) { b.meshDirty = true; if (!b.queued) { b.queued = true; queue.Enqueue(b); } }

        public void Kill(int i, bool smashed)
        {
            if (!alive[i]) return;
            alive[i] = false; destroyed++;
            int x = cx[i], y = cy[i], z = cz[i];
            grid[Index(x, y, z)] = 0;
            var b = buildings[owner[i]]; b.alive--;
            Queue(b); removed.Add(i);
            for (int k = 0; k < 6; k++)
            {
                int j = At(x + NX[k], y + NY[k], z + NZ[k]); if (j < 0) continue;
                if (damage[j] == 0 && rng.NextDouble() < .75) { damage[j] = 1; tile[j] = 2; }
                var o = buildings[owner[j]]; o.meshDirty = true;
                if (k != 3) { if (o.loose.Count < 600) o.loose.Add(j); Queue(o); }
            }
            if (smashed) broken.Add(new Broken { at = Centre(i), b = b, tint = tint[i], smashed = true });
        }

        public int DestroySphere(F3 p, float R)
        {
            float r2 = (R + 2) * (R + 2); int n = 0;
            int x0 = Math.Max(0, ToI(p.x - R)), x1 = Math.Min(GX - 1, ToI(p.x + R)), z0 = Math.Max(0, ToI(p.z - R)), z1 = Math.Min(GZ - 1, ToI(p.z + R));
            int y0 = Math.Max(0, ToY(p.y - R)), y1 = Math.Min(GY - 1, ToY(p.y + R));
            for (int y = y0; y <= y1; y++) for (int z = z0; z <= z1; z++) for (int x = x0; x <= x1; x++)
            {
                int j = grid[Index(x, y, z)] - 1; if (j < 0) continue;
                float dx = WX(x) - p.x, dy = WY(y) - p.y, dz = WX(z) - p.z;
                if (dx * dx + dy * dy + dz * dz > r2) continue;
                Kill(j, true); n++;
            }
            return n;
        }

        /// <summary>Destroys the core of a sphere and cracks a shell around it; cracked cells crumble after a few hits.</summary>
        public int DamageSphere(F3 p, float R, float shell)
        {
            int n = DestroySphere(p, R); float ro = R + 2 + shell;
            for (int y = Math.Max(0, ToY(p.y - ro)); y <= Math.Min(GY - 1, ToY(p.y + ro)); y++)
                for (int z = Math.Max(0, ToI(p.z - ro)); z <= Math.Min(GZ - 1, ToI(p.z + ro)); z++)
                    for (int x = Math.Max(0, ToI(p.x - ro)); x <= Math.Min(GX - 1, ToI(p.x + ro)); x++)
                    {
                        int j = grid[Index(x, y, z)] - 1; if (j < 0 || (Centre(j) - p).Length > ro) continue;
                        damage[j] = (byte)Math.Min(250, damage[j] + 1 + rng.Next(2)); tile[j] = 2; buildings[owner[j]].meshDirty = true;
                        if (damage[j] >= 4) { Kill(j, true); n++; }
                    }
            return n;
        }

        public int NearestCell(F3 p, float reach)
        {
            int best = -1; float bd = reach * reach; int R = (int)Math.Ceiling(reach / CW), ix = ToI(p.x), iy = ToY(p.y), iz = ToI(p.z);
            for (int y = iy - 2; y <= iy + 2; y++) for (int z = iz - R; z <= iz + R; z++) for (int x = ix - R; x <= ix + R; x++)
            {
                int j = At(x, y, z); if (j < 0) continue;
                F3 d = Centre(j) - p; float q = d.x * d.x + d.y * d.y + d.z * d.z;
                if (q < bd) { bd = q; best = j; }
            }
            return best;
        }

        /// <summary>Distance along a ray to the first building cell, or -1.</summary>
        public float Raycast(F3 o, F3 d, float max)
        {
            int x = ToI(o.x), y = ToY(o.y), z = ToI(o.z);
            int sx = d.x > 0 ? 1 : -1, sy = d.y > 0 ? 1 : -1, sz = d.z > 0 ? 1 : -1;
            float ax = Math.Abs(d.x), ay = Math.Abs(d.y), az = Math.Abs(d.z);
            float dx = ax < 1e-7f ? 1e30f : CW / ax, dy = ay < 1e-7f ? 1e30f : CH / ay, dz = az < 1e-7f ? 1e30f : CW / az;
            float bx = -Half + (x + (sx > 0 ? 1 : 0)) * CW, by = (y + (sy > 0 ? 1 : 0)) * CH, bz = -Half + (z + (sz > 0 ? 1 : 0)) * CW;
            float tx = ax < 1e-7f ? 1e30f : Math.Abs(bx - o.x) / ax, ty = ay < 1e-7f ? 1e30f : Math.Abs(by - o.y) / ay, tz = az < 1e-7f ? 1e30f : Math.Abs(bz - o.z) / az;
            for (float t = 0; t <= max;)
            {
                if (At(x, y, z) >= 0) return t;
                if (tx < ty && tx < tz) { t = tx; tx += dx; x += sx; } else if (ty < tz) { t = ty; ty += dy; y += sy; } else { t = tz; tz += dz; z += sz; }
            }
            return -1;
        }

        /// <summary>Takes a block of cells out of a building so a hero can carry it. Returns null when there is nothing to take.</summary>
        public Section Tear(int cell, F3 from, int size)
        {
            int b = owner[cell], sx = WX(cx[cell]) < from.x ? 1 : -1, sz = WX(cz[cell]) < from.z ? 1 : -1; var list = new List<int>();
            for (int dy = 0; dy < 2; dy++) for (int dz = 0; dz < size; dz++) for (int dx = 0; dx < size; dx++)
            {
                int j = At(cx[cell] - dx * sx, cy[cell] + dy, cz[cell] - dz * sz);
                if (j >= 0 && owner[j] == b) list.Add(j);
            }
            return list.Count == 0 ? null : MakeSection(list, buildings[b], true);
        }

        /* ---------- structure ---------- */
        Section MakeSection(List<int> list, Building b, bool small)
        {
            var s = new Section { from = b, small = small, cells = new Section.Cell[list.Count] }; F3 c = new F3();
            foreach (int i in list) c += Centre(i);
            c *= 1f / list.Count; s.centre = c;
            for (int k = 0; k < list.Count; k++) { int i = list[k]; s.cells[k] = new Section.Cell { at = Centre(i) - c, style = (byte)b.style, tile = tile[i], tint = tint[i] }; }
            foreach (int i in list) Kill(i, false);
            if (list.Count > 40) b.down = true;
            return s;
        }

        /// <summary>Checks up to <paramref name="budget"/> damaged buildings and adds whatever breaks away to <paramref name="falling"/>.</summary>
        public void Solve(int budget, List<Section> falling)
        {
            while (queue.Count > 0 && budget-- > 0) { var b = queue.Dequeue(); b.queued = false; Solve(b, falling); }
        }
        public int Pending => queue.Count;

        void Solve(Building b, List<Section> falling)
        {
            if (b.alive <= 0) { b.loose.Clear(); return; }
            // per floor: how much is left and where its centre is
            var n = new float[b.h + 1]; var sx = new float[b.h + 1]; var sz = new float[b.h + 1];
            for (int i = b.start; i < b.end; i++) if (alive[i]) { int y = cy[i]; n[y]++; sx[y] += WX(cx[i]); sz[y] += WX(cz[i]); }
            var an = new float[b.h + 1]; var ax = new float[b.h + 1]; var az = new float[b.h + 1];
            for (int y = b.h - 1; y >= 0; y--) { an[y] = an[y + 1] + n[y]; ax[y] = ax[y + 1] + sx[y]; az[y] = az[y + 1] + sz[y]; }
            for (int y = 0; y < b.h - 1; y++)
            {
                if (b.layerTotal[y] == 0 || an[y + 1] <= 0) continue;
                float ratio = n[y] / b.layerTotal[y]; if (ratio >= .72f) continue;
                float ox = ax[y + 1] / an[y + 1], oz = az[y + 1] / an[y + 1];
                float cX = n[y] > 0 ? sx[y] / n[y] : ox, cZ = n[y] > 0 ? sz[y] / n[y] : oz, dx = ox - cX, dz = oz - cZ, off = (float)Math.Sqrt(dx * dx + dz * dz);
                float half = Math.Max(CW, (off > 1e-3f ? (Math.Abs(dx) * b.w + Math.Abs(dz) * b.d) / off : (b.w + b.d) * .5f) * CW * .5f), rel = off / half;
                if (!(ratio < .4f || rel > .42f)) continue;
                // this floor gives way: everything above comes down, tipping towards the missing side when the support is one-sided
                bool lean = n[y] > 0 && rel > .22f && an[y + 1] > 8; float maxP = -1e9f; var sup = new List<int>();
                if (lean)
                {
                    dx /= off; dz /= off;
                    for (int i = b.start; i < b.end; i++) if (alive[i] && cy[i] == y) { maxP = Math.Max(maxP, (WX(cx[i]) - cX) * dx + (WX(cz[i]) - cZ) * dz); sup.Add(i); }
                    sup.Sort((p, q) => ((WX(cx[q]) * dx + WX(cz[q]) * dz)).CompareTo(WX(cx[p]) * dx + WX(cz[p]) * dz));
                }
                var fall = new List<int>();
                for (int i = b.start; i < b.end; i++) if (alive[i]) { if (cy[i] > y) fall.Add(i); else if (cy[i] == y && !lean) Kill(i, true); }
                var s = MakeSection(fall, b, false);
                if (lean) { s.leans = true; s.dir = new F3(dx, 0, dz); s.pivot = new F3(cX + dx * (maxP + CW * .5f), WY(y) + CH * .5f, cZ + dz * (maxP + CW * .5f)); s.lean = Math.Min(.35f, Math.Max(.05f, rel * .25f)); s.supports = sup.ToArray(); }
                falling.Add(s);
                break;
            }
            // parts that are no longer connected to the ground fall on their own
            stamp++; int qh = 0, qt = 0;
            for (int i = b.start; i < b.end; i++) if (alive[i] && cy[i] == 0) { visit[i] = stamp; bfs[qt++] = i; }
            Flood(b, ref qh, ref qt);
            for (int i = b.start, islands = 0; i < b.end && islands < 12; i++)
            {
                if (!alive[i] || visit[i] == stamp) continue;
                islands++; qh = 0; qt = 0; visit[i] = stamp; bfs[qt++] = i; Flood(b, ref qh, ref qt);
                var part = new List<int>(qt); for (int k = 0; k < qt; k++) part.Add(bfs[k]);
                falling.Add(MakeSection(part, b, part.Count < 4));
            }
            // barely held cells next to fresh damage drop off
            int drops = 0; var chk = b.loose.ToArray(); b.loose.Clear();
            foreach (int i in chk)
            {
                if (drops >= 30) break;
                if (!alive[i] || cy[i] == 0 || owner[i] != b.id) continue;
                int x = cx[i], y = cy[i], z = cz[i]; if (At(x, y - 1, z) >= 0) continue;
                int held = (At(x + 1, y, z) >= 0 ? 1 : 0) + (At(x - 1, y, z) >= 0 ? 1 : 0) + (At(x, y, z + 1) >= 0 ? 1 : 0) + (At(x, y, z - 1) >= 0 ? 1 : 0) + (At(x, y + 1, z) >= 0 ? 1 : 0);
                if (held <= 1) { drops++; falling.Add(MakeSection(new List<int> { i }, b, true)); }
            }
        }
        void Flood(Building b, ref int qh, ref int qt)
        {
            while (qh < qt)
            {
                int i = bfs[qh++];
                for (int k = 0; k < 6; k++) { int j = At(cx[i] + NX[k], cy[i] + NY[k], cz[i] + NZ[k]); if (j >= 0 && owner[j] == b.id && visit[j] != stamp) { visit[j] = stamp; bfs[qt++] = j; } }
            }
        }

        /// <summary>Puts every building back.</summary>
        public void Rebuild()
        {
            queue.Clear(); broken.Clear(); removed.Clear(); destroyed = 0;
            for (int i = 0; i < cx.Length; i++) { if (!alive[i]) { alive[i] = true; grid[Index(cx[i], cy[i], cz[i])] = i + 1; } tile[i] = tile0[i]; damage[i] = 0; }
            foreach (var b in buildings) { b.alive = b.end - b.start; b.down = false; b.queued = false; b.meshDirty = true; b.loose.Clear(); }
        }
    }
}
