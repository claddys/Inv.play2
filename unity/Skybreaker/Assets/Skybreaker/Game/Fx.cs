using System.Collections.Generic;
using UnityEngine;

namespace Skybreaker
{
    /// <summary>Dust, fire, sparks, shock rings, rubble pieces and scorched craters.</summary>
    public sealed class Fx
    {
        struct Piece { public Vector3 p, v, av; public Quaternion q; public float s, life; public Vector4 tint; public int kind; public bool rest; }
        struct Ring { public Transform t; public Material m; public float age, life, r0, r1, a; public Color c; }
        const int MAX = 2400;
        readonly Piece[] pieces = new Piece[MAX]; int count, next;
        readonly World world; readonly ParticleSystem dust, fire, spark; readonly Mesh rock, shard, ringMesh, bowl; readonly Material solid, glass, scorch; readonly Texture2D soft;
        readonly List<Ring> rings = new List<Ring>(); readonly Queue<GameObject> craters = new Queue<GameObject>(); readonly Transform root;
        readonly Matrix4x4[][] mx = { new Matrix4x4[1000], new Matrix4x4[1000] }; readonly Vector4[][] tn = { new Vector4[1000], new Vector4[1000] }; readonly MaterialPropertyBlock mpb = new MaterialPropertyBlock();
        public float shake;

        public Fx(World w, Transform parent)
        {
            world = w; root = new GameObject("Effects").transform; root.SetParent(parent, false);
            soft = new Texture2D(64, 64, TextureFormat.RGBA32, true) { name = "soft", wrapMode = TextureWrapMode.Clamp };
            var px = new Color[64 * 64]; for (int y = 0; y < 64; y++) for (int x = 0; x < 64; x++) { float d = new Vector2(x - 31.5f, y - 31.5f).magnitude / 31.5f, a = Mathf.SmoothStep(1, 0, d); a *= .75f + .25f * Mathf.PerlinNoise(x * .13f, y * .13f); px[y * 64 + x] = new Color(1, 1, 1, a); }
            soft.SetPixels(px); soft.Apply();
            dust = System("Dust", false, 3000, .35f, 1.7f); fire = System("Fire", true, 800, -.15f, .35f); spark = System("Sparks", true, 800, 1.2f, .6f);
            rock = Rock(false); shard = Rock(true); solid = Art.Lit("concrete", null, .95f); glass = Art.Lit("", null, .15f, .3f); ringMesh = RingMesh(); bowl = Bowl();
            scorch = Art.Lit(null, null, 1);
        }
        ParticleSystem System(string n, bool glow, int max, float gravity, float grow)
        {
            var g = new GameObject(n); g.transform.SetParent(root, false); var s = g.AddComponent<ParticleSystem>(); s.Stop();
            var m = s.main; m.loop = true; m.playOnAwake = false; m.maxParticles = max; m.simulationSpace = ParticleSystemSimulationSpace.World; m.gravityModifier = -gravity * (glow ? -1 : .1f); m.startSpeed = 0;
            var e = s.emission; e.enabled = false; var sh = s.shape; sh.enabled = false;
            var c = s.colorOverLifetime; c.enabled = true; var gr = new Gradient(); gr.SetKeys(new[] { new GradientColorKey(Color.white, 0), new GradientColorKey(Color.white, 1) }, new[] { new GradientAlphaKey(0, 0), new GradientAlphaKey(1, .08f), new GradientAlphaKey(.6f, .5f), new GradientAlphaKey(0, 1) }); c.color = gr;
            var z = s.sizeOverLifetime; z.enabled = true; z.size = new ParticleSystem.MinMaxCurve(1, AnimationCurve.EaseInOut(0, grow > 1 ? .4f : 1, 1, grow > 1 ? 1 : grow));
            var d = s.limitVelocityOverLifetime; d.enabled = !glow || gravity < 0; d.dampen = .08f; d.limit = 1.5f;
            var r = g.GetComponent<ParticleSystemRenderer>(); r.sharedMaterial = Art.Fx(glow, soft); r.maxParticleSize = 3; s.Play();
            return s;
        }
        static void Emit(ParticleSystem s, Vector3 p, Vector3 v, Color c, float size, float life)
        {
            var e = new ParticleSystem.EmitParams { position = p, velocity = v, startColor = c, startSize = size, startLifetime = life, rotation = Random.value * 360 }; s.Emit(e, 1);
        }

        public void Puff(Vector3 p, float k, Color? tint = null)
        {
            Color c = tint ?? new Color(.66f, .63f, .58f); float v = Random.Range(.85f, 1.1f); c = new Color(c.r * v, c.g * v, c.b * v, .55f);
            Emit(dust, p + Random.insideUnitSphere * k, new Vector3(Random.Range(-3f, 3f), Random.Range(1f, 4f), Random.Range(-3f, 3f)) * k, c, Random.Range(3f, 6f) * k, Random.Range(1.4f, 2.8f));
        }
        public void DustWave(Vector3 p, float R, int n, Color c)
        {
            for (int i = 0; i < n; i++) { float a = i * Mathf.PI * 2 / n + Random.value * .3f, s = R * Random.Range(.8f, 1.5f); c.a = .6f; Emit(dust, p + new Vector3(Mathf.Cos(a) * R * .2f, Random.value * 2, Mathf.Sin(a) * R * .2f), new Vector3(Mathf.Cos(a) * s, Random.Range(1f, 6f), Mathf.Sin(a) * s), c, Random.Range(6f, 13f), Random.Range(2.2f, 4.5f)); }
        }
        public void Sparks(Vector3 p, int n, Color c) { for (int i = 0; i < n; i++) Emit(spark, p, Random.onUnitSphere * Random.Range(8f, 26f), c, Random.Range(.15f, .4f), Random.Range(.25f, .6f)); }
        public void Explosion(Vector3 p, float k)
        {
            for (int i = 0; i < 16; i++) Emit(fire, p + Random.insideUnitSphere * k, Random.onUnitSphere * Random.Range(3f, 12f) * k, new Color(1, Random.Range(.35f, .7f), .15f, .9f), Random.Range(3f, 6f) * k, Random.Range(.35f, .8f));
            for (int i = 0; i < 10; i++) Puff(p, 1.3f * k, new Color(.2f, .19f, .18f));
            Sparks(p, 24, new Color(1, .75f, .3f)); AddRing(p, Vector3.up, 1, 9 * k, .4f, .8f, new Color(1, .7f, .4f)); Shake(p, .7f * k);
        }
        public void Shake(Vector3 p, float a) { float d = Vector3.Distance(world.CameraPos, p); shake = Mathf.Max(shake, a * Mathf.Clamp01(1.2f - d / 260)); }

        public void AddRing(Vector3 p, Vector3 n, float r0, float r1, float life, float alpha, Color c)
        {
            if (rings.Count > 40) return;
            var m = new Material(Art.Fx(true, null)); var g = Art.Object("ring", ringMesh, m, root, false); g.transform.position = p; g.transform.rotation = Quaternion.FromToRotation(Vector3.up, n);
            rings.Add(new Ring { t = g.transform, m = m, life = life, r0 = r0, r1 = r1, a = alpha, c = c });
        }
        /// <summary>kind 0 = masonry, 1 = glass.</summary>
        public void Debris(Vector3 p, Vector3 v, Color c, float size, int kind)
        {
            pieces[next] = new Piece { p = p, v = v, q = Random.rotation, av = Random.insideUnitSphere * 9, s = size, life = Random.Range(9f, 16f), tint = new Vector4(c.r, c.g, c.b, 1), kind = kind };
            next = (next + 1) % MAX; count = Mathf.Min(MAX, count + 1);
        }
        public void Broken(City c, Vector3 push)
        {
            int n = c.broken.Count; float keep = Mathf.Min(1, 90f / Mathf.Max(1, n));
            foreach (var b in c.broken)
            {
                if (Random.value > keep) continue;
                Vector3 p = Art.V(b.at); var st = c.styles[b.b.style]; Color k = new Color(st.debris.r * b.tint.r, st.debris.g * b.tint.g, st.debris.b * b.tint.b);
                for (int i = 0; i < 2; i++) { bool gl = st.glass && Random.value < .5f; Debris(p + Random.insideUnitSphere * 1.5f, push * Random.Range(.15f, .4f) + new Vector3(Random.Range(-7f, 7f), Random.Range(1f, 10f), Random.Range(-7f, 7f)), gl ? new Color(.45f, .62f, .72f) : k, gl ? Random.Range(.4f, 1f) : Random.Range(.6f, 1.9f), gl ? 1 : 0); }
                if (Random.value < .5f) Puff(p, 1);
            }
            c.broken.Clear();
        }
        public void Crater(float x, float z, float R)
        {
            if (world.city.IsWater(x, z)) return;
            var g = craters.Count >= 40 ? craters.Dequeue() : Art.Object("crater", bowl, scorch, root, false); craters.Enqueue(g);
            g.transform.position = new Vector3(x, world.city.GroundHeight(x, z) + .03f, z); g.transform.localScale = new Vector3(R, Mathf.Min(1.6f, R * .22f), R); g.transform.rotation = Quaternion.Euler(0, Random.value * 360, 0);
        }
        public void ClearAll() { count = next = 0; foreach (var g in craters) Object.Destroy(g); craters.Clear(); }

        public void Update(float dt)
        {
            shake *= Mathf.Exp(-4 * dt);
            for (int i = rings.Count - 1; i >= 0; i--)
            {
                var r = rings[i]; r.age += dt; float k = r.age / r.life; if (k >= 1) { Object.Destroy(r.m); Object.Destroy(r.t.gameObject); rings.RemoveAt(i); continue; }
                float s = Mathf.Lerp(r.r0, r.r1, 1 - (1 - k) * (1 - k)); r.t.localScale = new Vector3(s, s, s); var c = r.c; c.a = r.a * (1 - k); r.m.SetColor(Art.Colour, c); rings[i] = r;
            }
            var n = new int[2];
            for (int i = 0; i < count; i++)
            {
                var d = pieces[i]; if (d.life <= 0) continue; d.life -= dt;
                if (!d.rest)
                {
                    d.v.y -= 22 * dt; d.p += d.v * dt; float w = d.av.magnitude; if (w > .01f) d.q = Quaternion.AngleAxis(w * dt * 57.3f, d.av / w) * d.q;
                    float g = world.city.Support(d.p.x, d.p.z, d.p.y + 1, 2, out bool wet) + d.s * .25f;
                    if (wet && d.p.y < world.city.waterLevel) d.life = 0;
                    else if (!wet && d.p.y < g) { d.p.y = g; if (d.v.y < -3) { d.v = new Vector3(d.v.x * .55f, -d.v.y * .28f, d.v.z * .55f); d.av *= .5f; } else { d.rest = true; } }
                }
                float sc = d.s * Mathf.Clamp01(d.life); int k = d.kind; mx[k][n[k]] = Matrix4x4.TRS(d.p, d.q, new Vector3(sc, sc, sc)); tn[k][n[k]] = d.tint; pieces[i] = d;
                if (++n[k] == 1000) { Draw(k, 1000); n[k] = 0; }
            }
            Draw(0, n[0]); Draw(1, n[1]);
        }
        void Draw(int k, int n) { if (n == 0) return; mpb.SetVectorArray(Art.Tint, tn[k]); Graphics.DrawMeshInstanced(k == 0 ? rock : shard, 0, k == 0 ? solid : glass, mx[k], n, mpb); }

        static Mesh Rock(bool flat)
        {
            Vector3[] c = new Vector3[8]; var old = Random.state; Random.InitState(flat ? 5 : 3);
            for (int i = 0; i < 8; i++) c[i] = Vector3.Scale(new Vector3((i & 1) * 2 - 1, (i >> 1 & 1) * 2 - 1, (i >> 2 & 1) * 2 - 1) * .5f + Random.insideUnitSphere * .2f, flat ? new Vector3(1, .06f, .7f) : Vector3.one);
            Random.state = old; int[,] q = { { 0, 2, 3, 1 }, { 5, 7, 6, 4 }, { 4, 6, 2, 0 }, { 1, 3, 7, 5 }, { 2, 6, 7, 3 }, { 4, 0, 1, 5 } };
            var v = new List<Vector3>(); var u = new List<Vector2>(); var t = new List<int>(); var k = new List<Color>();
            for (int f = 0; f < 6; f++) { int o = v.Count; for (int i = 0; i < 4; i++) { v.Add(c[q[f, i]]); k.Add(Color.white); u.Add(new Vector2(i >> 1, (i + 1 >> 1) & 1)); } t.AddRange(new[] { o, o + 1, o + 2, o, o + 2, o + 3 }); }
            var m = new Mesh { name = flat ? "shard" : "rock" }; m.SetVertices(v); m.SetUVs(0, u); m.SetColors(k); m.SetTriangles(t, 0); m.RecalculateNormals(); m.RecalculateBounds(); return m;
        }
        static Mesh RingMesh()
        {
            const int N = 48; var v = new Vector3[N * 3]; var c = new Color[N * 3]; var t = new List<int>();
            for (int i = 0; i < N; i++) { float a = i * Mathf.PI * 2 / N; var d = new Vector3(Mathf.Cos(a), 0, Mathf.Sin(a)); v[i * 3] = d * .72f; v[i * 3 + 1] = d * .95f; v[i * 3 + 2] = d; c[i * 3] = new Color(1, 1, 1, 0); c[i * 3 + 1] = Color.white; c[i * 3 + 2] = new Color(1, 1, 1, 0); int j = (i + 1) % N; for (int k = 0; k < 2; k++) t.AddRange(new[] { i * 3 + k, j * 3 + k, j * 3 + k + 1, i * 3 + k, j * 3 + k + 1, i * 3 + k + 1 }); }
            var m = new Mesh { name = "ring", vertices = v, uv = new Vector2[N * 3], colors = c, triangles = t.ToArray() }; m.RecalculateBounds(); return m;
        }
        // a dark dish with a raised, broken rim, laid over the street
        static Mesh Bowl()
        {
            const int N = 30; float[] r = { 0, .45f, .8f, 1f, 1.35f }, h = { .05f, .08f, .5f, .62f, 0 }; float[] g = { .02f, .03f, .09f, .2f, .13f }; var v = new List<Vector3>(); var c = new List<Color>(); var t = new List<int>();
            for (int k = 0; k < r.Length; k++) for (int i = 0; i < N; i++) { float a = i * Mathf.PI * 2 / N, w = 1 + .1f * Mathf.Sin(a * 3 + 1) + .07f * Mathf.Sin(a * 7 + 2); float hh = h[k] * (k > 1 && k < 4 ? .6f + .6f * Mathf.Abs(Mathf.Sin(a * 5 + k)) : 1); v.Add(new Vector3(Mathf.Cos(a) * r[k] * w, hh, Mathf.Sin(a) * r[k] * w)); c.Add(new Color(g[k], g[k] * .93f, g[k] * .85f)); }
            for (int k = 0; k < r.Length - 1; k++) for (int i = 0; i < N; i++) { int j = (i + 1) % N, a = k * N + i, b = k * N + j; t.AddRange(new[] { a, b, b + N, a, b + N, a + N }); }
            var m = new Mesh { name = "crater" }; m.SetVertices(v); m.SetUVs(0, new List<Vector2>(new Vector2[v.Count])); m.SetColors(c); m.SetTriangles(t, 0); m.RecalculateNormals(); m.RecalculateBounds(); return m;
        }
    }
}
