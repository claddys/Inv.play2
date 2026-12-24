using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Skybreaker
{
    /// <summary>Draws the city: one mesh per building, containing only the faces that touch air, rebuilt when it is damaged.</summary>
    public sealed class CityView
    {
        const float ATL = 1024, TS = 128, PAD = 6, INNER = (TS - 2 * PAD) / ATL;
        static readonly Vector3Int[] DIR = { new Vector3Int(1, 0, 0), new Vector3Int(-1, 0, 0), new Vector3Int(0, 1, 0), new Vector3Int(0, -1, 0), new Vector3Int(0, 0, 1), new Vector3Int(0, 0, -1) };
        public readonly City city;
        public readonly Material side, roof;
        readonly Material[] both;
        readonly MeshFilter[] filters; readonly MeshRenderer[] renderers;
        readonly List<Vector3> v = new List<Vector3>(), n = new List<Vector3>(); readonly List<Vector2> uv = new List<Vector2>(); readonly List<Color> col = new List<Color>();
        readonly List<int> ts = new List<int>(), tr = new List<int>();
        int cursor;

        public CityView(City c, Transform parent)
        {
            city = c; side = Art.Lit("city_atlas", "city_atlas_orm", 1, 1); roof = Art.Lit("city_roof", null, .95f); both = new[] { side, roof };
            filters = new MeshFilter[c.buildings.Count]; renderers = new MeshRenderer[c.buildings.Count];
            var root = new GameObject("City").transform; root.SetParent(parent, false);
            foreach (var b in c.buildings)
            {
                var g = new GameObject("Building " + b.id + " (" + c.styles[b.style].name + ")"); g.transform.SetParent(root, false);
                g.transform.position = Origin(b); filters[b.id] = g.AddComponent<MeshFilter>(); renderers[b.id] = g.AddComponent<MeshRenderer>(); renderers[b.id].sharedMaterials = both;
            }
        }
        Vector3 Origin(Building b) => new Vector3(city.WX(b.x0), 0, city.WX(b.z0));

        /// <summary>Texture tile of a wall: x, y = size, z, w = offset.</summary>
        public static Vector4 TileOf(int style, int variant) => new Vector4(INNER, INNER, (((style >> 3) * 4 + variant) * TS + PAD) / ATL, 1 - ((style & 7) * TS + TS - PAD) / ATL);

        void Face(int f, Vector3 c, Vector4 t, Color k)
        {
            Vector3 nn = DIR[f], up = f == 2 || f == 3 ? Vector3.forward : Vector3.up, right = Vector3.Cross(up, -nn); bool top = f == 2 || f == 3;
            float hw = city.CW / 2, hu = top ? city.CW / 2 : city.CH / 2, hn = top ? city.CH / 2 : city.CW / 2;
            Vector3 m = c + nn * hn; int o = v.Count;
            v.Add(m - right * hw - up * hu); v.Add(m - right * hw + up * hu); v.Add(m + right * hw + up * hu); v.Add(m + right * hw - up * hu);
            for (int i = 0; i < 4; i++) { n.Add(nn); col.Add(k); }
            if (top) { uv.Add(new Vector2(0, 0)); uv.Add(new Vector2(0, 1)); uv.Add(new Vector2(1, 1)); uv.Add(new Vector2(1, 0)); }
            else { uv.Add(new Vector2(t.z, t.w)); uv.Add(new Vector2(t.z, t.w + t.y)); uv.Add(new Vector2(t.z + t.x, t.w + t.y)); uv.Add(new Vector2(t.z + t.x, t.w)); }
            var l = top ? tr : ts; l.Add(o); l.Add(o + 1); l.Add(o + 2); l.Add(o); l.Add(o + 2); l.Add(o + 3);
        }
        void Begin() { v.Clear(); n.Clear(); uv.Clear(); col.Clear(); ts.Clear(); tr.Clear(); }
        void Finish(Mesh m)
        {
            m.Clear(); m.indexFormat = v.Count > 65000 ? IndexFormat.UInt32 : IndexFormat.UInt16;
            m.SetVertices(v); m.SetNormals(n); m.SetUVs(0, uv); m.SetColors(col); m.subMeshCount = 2; m.SetTriangles(ts, 0); m.SetTriangles(tr, 1); m.RecalculateBounds();
        }

        void Build(Building b)
        {
            b.meshDirty = false; Begin(); Vector3 o = Origin(b);
            for (int i = b.start; i < b.end; i++)
            {
                if (!city.alive[i]) continue;
                int x = city.cx[i], y = city.cy[i], z = city.cz[i]; Vector3 c = Art.V(city.Centre(i)) - o; var t = TileOf(b.style, city.tile[i]); var k = Art.C(city.tint[i]);
                for (int f = 0; f < 6; f++) { var d = DIR[f]; if (y + d.y < 0 || city.At(x + d.x, y + d.y, z + d.z) >= 0) continue; Face(f, c, t, k); }
            }
            var mf = filters[b.id]; if (mf.sharedMesh == null) mf.sharedMesh = new Mesh { name = "building" };
            Finish(mf.sharedMesh); renderers[b.id].enabled = v.Count > 0;
        }

        /// <summary>Rebuilds damaged buildings: at most <paramref name="budget"/> a frame, taking turns so none waits long.</summary>
        public void Refresh(int budget)
        {
            int N = city.buildings.Count;
            for (int k = 0; k < N && budget > 0; k++) { var b = city.buildings[(cursor + k) % N]; if (!b.meshDirty) continue; Build(b); budget--; if (budget == 0) cursor = (b.id + 1) % N; }
        }

        /// <summary>Mesh for a torn-out piece, centred on the piece.</summary>
        public Mesh SectionMesh(Section s, out Vector3 half)
        {
            Begin(); var set = new HashSet<Vector3Int>(); half = Vector3.zero;
            Vector3Int Key(F3 p) => new Vector3Int(Mathf.RoundToInt((p.x - s.cells[0].at.x) / city.CW), Mathf.RoundToInt((p.y - s.cells[0].at.y) / city.CH), Mathf.RoundToInt((p.z - s.cells[0].at.z) / city.CW));
            foreach (var c in s.cells) { set.Add(Key(c.at)); half = Vector3.Max(half, new Vector3(Mathf.Abs(c.at.x) + city.CW / 2, Mathf.Abs(c.at.y) + city.CH / 2, Mathf.Abs(c.at.z) + city.CW / 2)); }
            foreach (var c in s.cells) for (int f = 0; f < 6; f++) if (!set.Contains(Key(c.at) + DIR[f])) Face(f, Art.V(c.at), TileOf(c.style, c.tile), Art.C(c.tint));
            // rough up the outline so it looks torn rather than cut; corners that meet move together
            for (int i = 0; i < v.Count; i++) { Vector3 p = v[i]; float h = Mathf.Sin(p.x * 12.9f + p.y * 78.2f + p.z * 37.7f) * 43758.5f; h -= Mathf.Floor(h); v[i] = p * (1 - .12f * h); }
            var m = new Mesh { name = "piece" }; Finish(m); m.RecalculateNormals(); return m;
        }

        static Mesh cube;
        /// <summary>A single cell with unit texture coordinates, for drawing falling sections with instancing.</summary>
        public Mesh CellMesh()
        {
            if (cube != null) return cube;
            Begin(); for (int f = 0; f < 6; f++) Face(f, Vector3.zero, new Vector4(1, 1, 0, 0), Color.white);
            cube = new Mesh { name = "cell" }; Finish(cube); return cube;
        }
        public Material[] Materials => both;
    }
}
