using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Skybreaker
{
    /// <summary>Streets, water and the thousands of small things on them. Trees, lamps and benches are drawn with instancing and can be broken.</summary>
    public sealed class Scenery
    {
        sealed class Tile { public Matrix4x4[] m; public Vector4[] tint; public Bounds box; }
        sealed class Set { public string name; public Mesh mesh; public Material mat; public List<Tile> tiles = new List<Tile>(); public float far; public bool shadows, breaks, roof; public Color colour; }
        const float SIZE = 200; const int BATCH = 500; static readonly Vector4[] plain = Plain();
        static Vector4[] Plain() { var a = new Vector4[1000]; for (int i = 0; i < a.Length; i++) a[i] = new Vector4(1, 1, 0, 0); return a; }
        /// <summary>Instanced draws do not reliably fall back to the material's value, so the tile is always passed.</summary>
        public static Vector4[] PlainTiles => plain;
        readonly List<Set> sets = new List<Set>(); readonly SceneryData data; readonly World world;
        readonly MaterialPropertyBlock mpb = new MaterialPropertyBlock(); readonly Plane[] planes = new Plane[6];
        readonly Dictionary<int, List<(Tile, int)>> onRoof = new Dictionary<int, List<(Tile, int)>>();

        public Scenery(World w, SceneryData d, Transform parent)
        {
            world = w; data = d; var root = new GameObject("Ground").transform; root.SetParent(parent, false);
            for (int i = 0; i < d.ground.Count; i++)
            {
                var md = d.ground[i]; var g = Art.Object(md.name, Art.MakeMesh(md), Art.MaterialFor(md), root, md.name == "statics");
                g.transform.position = new Vector3(0, d.groundY[i], 0);
            }
            foreach (var s in d.sets)
            {
                bool furn = s.mesh.name.StartsWith("furn:"); string n = furn ? s.mesh.name.Substring(5) : s.mesh.name; bool tree = n == "tree" || n == "conifer" || n == "palm";
                var q = new Set { name = n, mesh = Art.MakeMesh(s.mesh), mat = Art.MaterialFor(s.mesh), breaks = furn && !n.StartsWith("roof"), roof = n.StartsWith("roof"), far = !furn ? 6000 : tree ? 1600 : n.StartsWith("roof") ? 1000 : n.StartsWith("lamp") || n.StartsWith("signal") ? 700 : 350, shadows = furn };
                q.colour = tree ? new Color(.12f, .25f, .06f) : new Color(.3f, .3f, .3f); sets.Add(q); Fill(q, s);
            }
        }
        void Fill(Set q, InstanceSet s)
        {
            q.tiles.Clear(); var by = new Dictionary<Vector2Int, List<int>>();
            for (int i = 0; i < s.items.Length; i++) { var p = s.items[i].pos; var k = new Vector2Int(Mathf.FloorToInt(p.x / SIZE), Mathf.FloorToInt(p.z / SIZE)); if (!by.TryGetValue(k, out var l)) by[k] = l = new List<int>(); l.Add(i); }
            foreach (var l in by.Values) for (int o = 0; o < l.Count; o += BATCH)
            {
                int n = Mathf.Min(BATCH, l.Count - o); var t = new Tile { m = new Matrix4x4[n], tint = new Vector4[n] };
                for (int i = 0; i < n; i++)
                {
                    var p = s.items[l[o + i]]; Vector3 at = Art.V(p.pos); t.m[i] = Matrix4x4.TRS(at, Art.Q(p), Art.V(p.scale)); t.tint[i] = Art.C4(p.tint);
                    var b = new Bounds(at + Vector3.up * 4, Vector3.Max(Vector3.one * 12, Art.V(p.scale) * 1.5f)); if (i == 0) t.box = b; else t.box.Encapsulate(b);
                    if (q.roof) { int c = world.city.CellAt(new F3(p.pos.x, p.pos.y - 1, p.pos.z)); if (c >= 0) { if (!onRoof.TryGetValue(c, out var r)) onRoof[c] = r = new List<(Tile, int)>(); r.Add((t, i)); } }
                }
                q.tiles.Add(t);
            }
        }
        public void Reset() { onRoof.Clear(); for (int i = 0; i < sets.Count; i++) Fill(sets[i], data.sets[i]); }

        /// <summary>Water tanks and air conditioners go with the roof under them.</summary>
        public void CellsRemoved(List<int> cells)
        {
            foreach (int c in cells) if (onRoof.TryGetValue(c, out var l))
            {
                foreach (var (t, i) in l) { Vector3 p = t.m[i].GetColumn(3); t.m[i] = Matrix4x4.zero; world.fx.Debris(p + Vector3.up, new Vector3(Random.Range(-5f, 5f), 5, Random.Range(-5f, 5f)), new Color(.5f, .5f, .52f), 1.7f, 0); }
                onRoof.Remove(c);
            }
        }
        /// <summary>Knocks down street furniture and trees near a point near the ground.</summary>
        public int Break(Vector3 p, float R, Vector3 push)
        {
            int hit = 0;
            foreach (var s in sets) if (s.breaks) foreach (var t in s.tiles)
            {
                if (t.box.SqrDistance(p) > R * R) continue;
                for (int i = 0; i < t.m.Length; i++)
                {
                    Vector3 at = t.m[i].GetColumn(3); if (t.m[i].m33 == 0) continue; float dx = at.x - p.x, dz = at.z - p.z; if (dx * dx + dz * dz > R * R || p.y - at.y > R + 6) continue;
                    t.m[i] = Matrix4x4.zero; hit++; Vector3 v = push * .35f + new Vector3(dx, 0, dz).normalized * 8;
                    if (hit < 25) for (int k = 0; k < 5; k++) world.fx.Debris(at + Vector3.up * (k + .5f), v + new Vector3(Random.Range(-4f, 4f), Random.Range(2f, 9f), Random.Range(-4f, 4f)), s.colour * Random.Range(.7f, 1.3f), Random.Range(.4f, 1.1f), 0);
                }
            }
            return hit;
        }
        public void Draw(Camera cam)
        {
            GeometryUtility.CalculateFrustumPlanes(cam, planes); Vector3 c = cam.transform.position;
            foreach (var s in sets) foreach (var t in s.tiles)
            {
                float d = Mathf.Sqrt(t.box.SqrDistance(c)); if (d > s.far || (d > 180 && !GeometryUtility.TestPlanesAABB(planes, t.box))) continue;
                mpb.Clear(); mpb.SetVectorArray(Art.Tint, t.tint); mpb.SetVectorArray(Art.Tile, plain);
                Graphics.DrawMeshInstanced(s.mesh, 0, s.mat, t.m, t.m.Length, mpb, s.shadows && d < 160 ? ShadowCastingMode.On : ShadowCastingMode.Off);
            }
        }
    }
}
