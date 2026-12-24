using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Skybreaker
{
    /// <summary>Turns exported data into Unity meshes and materials.</summary>
    public static class Art
    {
        public const string Root = "";
        static readonly Dictionary<string, Material> mats = new Dictionary<string, Material>();
        public static readonly int Tint = Shader.PropertyToID("_Tint"), Tile = Shader.PropertyToID("_Tile"), Colour = Shader.PropertyToID("_Color");

        public static void Clear() { mats.Clear(); }
        public static byte[] Data(string name)
        {
            var t = Resources.Load<TextAsset>("Data/" + name);
            if (t == null) throw new System.IO.FileNotFoundException("Resources/Data/" + name + ".bytes is missing");
            return t.bytes;
        }
        public static Texture2D Tex(string name) => string.IsNullOrEmpty(name) ? null : Resources.Load<Texture2D>("Textures/" + name);
        public static Shader Shade(string name)
        {
            var s = Resources.Load<Shader>("Shaders/" + name);
            if (s == null) { Debug.LogError("Skybreaker: shader " + name + " did not load"); s = Shader.Find("Standard"); }
            return s;
        }
        public static Vector3 V(F3 a) => new Vector3(a.x, a.y, a.z);
        public static F3 F(Vector3 a) => new F3(a.x, a.y, a.z);
        public static Color C(Tint t) => new Color(t.r, t.g, t.b, 1);
        public static Vector4 C4(Tint t) => new Vector4(t.r, t.g, t.b, 1);
        public static Quaternion Q(Placement p) => new Quaternion(p.qx, p.qy, p.qz, p.qw);

        public static Mesh MakeMesh(MeshData d)
        {
            int n = d.pos.Length; var v = new Vector3[n]; var nn = new Vector3[n]; var uv = new Vector2[n]; var c = new Color[n];
            for (int i = 0; i < n; i++) { v[i] = V(d.pos[i]); nn[i] = V(d.nrm[i]); uv[i] = new Vector2(d.uv[i * 2], d.uv[i * 2 + 1]); var t = d.col[i]; c[i] = new Color(t.r, t.g, t.b, t.a); }
            var m = new Mesh { name = d.name, indexFormat = n > 65000 ? IndexFormat.UInt32 : IndexFormat.UInt16 };
            m.vertices = v; m.normals = nn; m.uv = uv; m.colors = c; m.triangles = d.tris; m.RecalculateBounds();
            if (d.Water) m.RecalculateTangents();
            return m;
        }

        public static Material Lit(string texture, string orm = null, float rough = .85f, float metal = 0)
        {
            string key = texture + "|" + orm + "|" + rough + "|" + metal;
            if (mats.TryGetValue(key, out var m) && m != null) return m;
            m = new Material(Shade("SB_Lit")) { name = key, enableInstancing = true };
            var t = Tex(texture); if (t != null) m.SetTexture("_MainTex", t);
            var o = Tex(orm); if (o != null) m.SetTexture("_ORM", o);
            m.SetFloat("_Rough", rough); m.SetFloat("_Metal", metal);
            return mats[key] = m;
        }

        public static Material MaterialFor(MeshData d)
        {
            string key = d.texture + "|" + d.flags + "|" + d.rough + "|" + d.metal + "|" + d.cr + d.cg + d.cb;
            if (mats.TryGetValue(key, out var m) && m != null) return m;
            if (d.Water) { m = new Material(Shade("SB_Water")); m.SetTexture("_Waves", Tex("water_n")); }
            else
            {
                m = new Material(Shade("SB_Lit")) { enableInstancing = true };
                var t = Tex(d.texture); if (t != null) m.SetTexture("_MainTex", t);
                m.SetColor(Colour, new Color(d.cr, d.cg, d.cb).gamma);   // colour properties are given in sRGB
                m.SetFloat("_Rough", d.rough); m.SetFloat("_Metal", d.metal); m.SetFloat("_Cutoff", d.Cutout ? .5f : -1); m.SetFloat("_Cull", d.TwoSided ? 0 : 2); m.SetFloat("_Bias", d.Overlay ? -2 : 0);
            }
            m.name = d.name;
            return mats[key] = m;
        }

        public static Material Fx(bool glow, Texture tex)
        {
            string key = "fx" + glow + (tex != null ? tex.name : "");
            if (mats.TryGetValue(key, out var m) && m != null) return m;
            m = new Material(Shade("SB_FX")) { name = key };
            if (tex != null) m.SetTexture("_MainTex", tex);
            m.SetFloat("_Dst", glow ? (float)BlendMode.One : (float)BlendMode.OneMinusSrcAlpha);
            return mats[key] = m;
        }

        public static GameObject Object(string name, Mesh mesh, Material mat, Transform parent, bool shadows = true)
        {
            var g = new GameObject(name); g.transform.SetParent(parent, false);
            g.AddComponent<MeshFilter>().sharedMesh = mesh; var r = g.AddComponent<MeshRenderer>(); r.sharedMaterial = mat;
            r.shadowCastingMode = shadows ? ShadowCastingMode.On : ShadowCastingMode.Off;
            return g;
        }
    }
}
