using System.Collections.Generic;
using UnityEngine;

namespace Skybreaker
{
    /// <summary>
    /// A hero's body: skinned mesh, cape and gear, plus a small mixer that blends the recorded animations.
    /// Base clips fade by weight; one action (punch, throw...) plays on top, optionally only on the upper body.
    /// </summary>
    public sealed class HeroRig
    {
        public readonly HeroData data; public readonly GameObject root; public readonly Dictionary<string, Transform> bones = new Dictionary<string, Transform>();
        readonly Transform[] joints; readonly int stride; readonly float[] sum, tmp, act; readonly bool[] upper;
        sealed class Layer { public ClipData c; public float w, target, rate, t; }
        readonly Dictionary<string, Layer> layers = new Dictionary<string, Layer>();
        ClipData action; float actT, actW, actRate, actLegs, legs; bool actHold;
        // cape
        Mesh cape; Transform capeT; Vector3[] cape0, cape1; float cTop, cLen, th, thv, ph, phv; readonly float[] cy = new float[17], cz = new float[17];
        readonly List<Object> owned = new List<Object>();

        public HeroRig(HeroData d, Transform parent)
        {
            data = d; root = new GameObject(d.id); root.transform.SetParent(parent, false);
            var t = new Transform[d.bones.Length]; var bind = new Matrix4x4[t.Length];
            for (int i = 0; i < t.Length; i++) { var b = d.bones[i]; t[i] = new GameObject(b.name).transform; bones[b.name] = t[i]; bind[i] = Matrix4x4.Translate(Art.V(b.bind)); }
            for (int i = 0; i < t.Length; i++) { t[i].SetParent(d.bones[i].parent < 0 ? root.transform : t[d.bones[i].parent], false); t[i].localPosition = Art.V(d.bones[i].rest); }
            var mesh = Art.MakeMesh(d.body); var w = new BoneWeight[d.body.pos.Length];
            for (int i = 0; i < w.Length; i++)
            {
                int o = i * 8; var s = d.body.skin; float q = s[o + 4] + s[o + 5] + s[o + 6] + s[o + 7]; if (q <= 0) { q = 1; }
                w[i] = new BoneWeight { boneIndex0 = s[o], boneIndex1 = s[o + 1], boneIndex2 = s[o + 2], boneIndex3 = s[o + 3], weight0 = s[o + 4] / q, weight1 = s[o + 5] / q, weight2 = s[o + 6] / q, weight3 = s[o + 7] / q };
            }
            mesh.boneWeights = w; mesh.bindposes = bind; owned.Add(mesh);
            var g = new GameObject("body"); g.transform.SetParent(root.transform, false); var r = g.AddComponent<SkinnedMeshRenderer>();
            r.sharedMesh = mesh; r.bones = t; r.rootBone = bones["hips"]; r.localBounds = new Bounds(Vector3.zero, Vector3.one * 8); r.updateWhenOffscreen = false; r.sharedMaterial = Skin(d.body, false);
            foreach (var p in d.parts)
            {
                var pm = Art.MakeMesh(p.mesh); owned.Add(pm); var o = Art.Object(p.cape ? "cape" : "gear", pm, p.cape ? Skin(d.body, true) : Gear(), bones[p.bone]);
                o.transform.localPosition = Art.V(p.local.pos); o.transform.localRotation = Art.Q(p.local); o.transform.localScale = Art.V(p.local.scale);
                if (p.cape) { cape = pm; pm.MarkDynamic(); capeT = o.transform; cape0 = pm.vertices; cape1 = pm.vertices; cTop = -1e9f; float lo = 1e9f; foreach (var v in cape0) { cTop = Mathf.Max(cTop, v.y); lo = Mathf.Min(lo, v.y); } cLen = Mathf.Max(.2f, cTop - lo); }
            }
            joints = new Transform[d.joints.Length]; upper = new bool[joints.Length]; for (int i = 0; i < joints.Length; i++) { string n = d.joints[i]; joints[i] = bones[n]; upper[i] = !(n == "hips" || n.StartsWith("hip") || n.StartsWith("knee") || n.StartsWith("ankle")); }
            stride = 3 + joints.Length * 4; sum = new float[stride]; tmp = new float[stride]; act = new float[stride];
        }
        Material Gear() { var m = new Material(Art.Shade("SB_Hero")); m.SetColor("_Ink", new Color(data.inkR, data.inkG, data.inkB).gamma); owned.Add(m); return m; }   // weapons are coloured per vertex
        Material Skin(MeshData b, bool twoSided)
        {
            var m = new Material(Art.Shade("SB_Hero")); m.SetTexture("_MainTex", Art.Tex(b.texture)); m.SetTexture("_ORM", Art.Tex(b.orm)); m.SetTexture("_Glow", Art.Tex(b.glow)); m.SetColor("_Ink", new Color(data.inkR, data.inkG, data.inkB).gamma); m.SetFloat("_Cull", twoSided ? 0 : 2); owned.Add(m); return m;
        }
        public void Dispose() { Object.Destroy(root); foreach (var o in owned) Object.Destroy(o); }
        public bool Has(string clip) => data.clips.ContainsKey(clip);

        /// <summary>Sets how strongly a base clip should show; weights are normalised, <paramref name="rate"/> is how fast it gets there.</summary>
        public void Base(string clip, float weight, float rate = 9)
        {
            if (!layers.TryGetValue(clip, out var l)) { if (weight <= 0 || !data.clips.TryGetValue(clip, out var c)) return; layers[clip] = l = new Layer { c = c }; }
            if (l.w < .01f && weight > 0 && !l.c.loop) l.t = 0;
            l.target = weight; l.rate = rate;
        }
        public void Phase(string clip, float phase) { if (layers.TryGetValue(clip, out var l)) l.t = phase * l.c.Length; }
        public void Restart(string clip) { if (layers.TryGetValue(clip, out var l)) l.t = 0; }

        /// <summary>Plays a one-shot on top. legsToo = 0 keeps the base animation on the legs. Returns the time of impact.</summary>
        public float Play(string clip, float legsToo, float rate = 1, bool hold = false)
        {
            if (!data.clips.TryGetValue(clip, out var c)) return 0; action = c; actT = 0; actRate = rate; actLegs = legsToo; actHold = hold; return c.loop ? 0 : c.info / rate;
        }
        public void Stop() { action = null; }
        public bool Playing => action != null;

        void Sample(ClipData c, float time, float[] o)
        {
            float f = time * 30; int n = c.frames, a, b; float k;
            if (c.loop) { f = Mathf.Repeat(f, n); a = (int)f % n; b = (a + 1) % n; k = f - Mathf.Floor(f); } else { f = Mathf.Clamp(f, 0, n - 1); a = (int)f; b = Mathf.Min(n - 1, a + 1); k = f - a; }
            int A = a * stride, B = b * stride; for (int i = 0; i < 3; i++) o[i] = Mathf.Lerp(c.data[A + i], c.data[B + i], k);
            for (int j = 3; j < stride; j += 4) Nlerp(c.data, A + j, c.data, B + j, k, o, j);
        }
        static void Nlerp(float[] x, int i, float[] y, int j, float k, float[] o, int q)
        {
            float d = x[i] * y[j] + x[i + 1] * y[j + 1] + x[i + 2] * y[j + 2] + x[i + 3] * y[j + 3], s = d < 0 ? -k : k, r = 1 - k; float a = x[i] * r + y[j] * s, b = x[i + 1] * r + y[j + 1] * s, c = x[i + 2] * r + y[j + 2] * s, e = x[i + 3] * r + y[j + 3] * s, l = 1 / Mathf.Sqrt(Mathf.Max(1e-9f, a * a + b * b + c * c + e * e)); o[q] = a * l; o[q + 1] = b * l; o[q + 2] = c * l; o[q + 3] = e * l;
        }

        public void Update(float dt, Vector3 velocity)
        {
            float total = 0; bool first = true;
            foreach (var l in layers.Values)
            {
                l.w = Mathf.Lerp(l.w, l.target, 1 - Mathf.Exp(-l.rate * dt)); if (l.target <= 0 && l.w < .004f) { l.w = 0; continue; } l.t += dt;
                Sample(l.c, l.t, tmp); total += l.w; float k = first ? 1 : l.w / total; first = false;
                if (k >= 1) System.Array.Copy(tmp, sum, stride); else { for (int i = 0; i < 3; i++) sum[i] = Mathf.Lerp(sum[i], tmp[i], k); for (int j = 3; j < stride; j += 4) Nlerp(sum, j, tmp, j, k, sum, j); }
            }
            if (first) { sum[0] = data.bones[0].rest.x; sum[1] = data.bones[0].rest.y; sum[2] = data.bones[0].rest.z; for (int j = 3; j < stride; j += 4) { sum[j] = sum[j + 1] = sum[j + 2] = 0; sum[j + 3] = 1; } }
            bool on = false;
            if (action != null) { actT += dt * actRate; on = actHold || action.loop || actT < action.Length - .1f; Sample(action, actT, act); if (!on && actT > action.Length + .3f) action = null; }
            actW = Mathf.Lerp(actW, on ? 1 : 0, 1 - Mathf.Exp(-(on ? 34 : 8) * dt)); legs = Mathf.Lerp(legs, on ? actLegs : 0, 1 - Mathf.Exp(-(on ? 30 : 9) * dt));
            for (int i = 0; i < 3; i++) sum[i] = Mathf.Lerp(sum[i], act[i], legs * actW);
            joints[0].localPosition = new Vector3(sum[0], sum[1], sum[2]);
            for (int j = 0; j < joints.Length; j++) { int o = 3 + j * 4; float k = upper[j] ? actW : actW * legs; if (k > .002f && act[o] * act[o] + act[o + 3] * act[o + 3] + act[o + 1] * act[o + 1] + act[o + 2] * act[o + 2] > .5f) Nlerp(sum, o, act, o, k, sum, o); joints[j].localRotation = new Quaternion(sum[o], sum[o + 1], sum[o + 2], sum[o + 3]); }
            if (cape != null) Cape(dt, velocity);
        }

        void Cape(float dt, Vector3 velocity)
        {
            var inv = Quaternion.Inverse(capeT.parent.rotation); Vector3 wind = inv * -velocity; float w = wind.magnitude; Vector3 g = inv * new Vector3(0, -9.8f, 0) + wind * (w * .08f); float l = Mathf.Max(1e-3f, g.magnitude); if (g.z > -.06f * l) g.z = -.06f * l;
            float tt = Mathf.Clamp(Mathf.Atan2(-g.z, -g.y), 0, 2.7f), tp = Mathf.Clamp(Mathf.Atan2(g.x, Mathf.Sqrt(g.y * g.y + g.z * g.z)) * .8f, -.8f, .8f), flut = Mathf.SmoothStep(0, 1, Mathf.InverseLerp(3, 40, w)) * (.5f + .5f * Mathf.InverseLerp(40, 200, w));
            int n = dt > .02f ? 2 : 1; float h = Mathf.Min(dt, .05f) / n; for (int i = 0; i < n; i++) { thv += (55 * (tt - th) - 7 * thv) * h; th += thv * h; phv += (40 * (tp - ph) - 6 * phv) * h; ph += phv * h; }
            float T = Time.time, a0 = Mathf.Clamp(th, 0, 2.8f), fr = 7 + flut * 14, amp = .12f + flut * .5f, sx = Mathf.Sin(ph) * cLen;
            for (int k = 0; k < 16; k++) { float s = k / 16f, a = a0 * (.4f + .6f * s) + Mathf.Sin(T * fr - s * 7) * amp * s * (.3f + flut); cy[k + 1] = cy[k] - Mathf.Cos(a) * cLen / 16; cz[k + 1] = cz[k] - Mathf.Sin(a) * cLen / 16; }
            for (int i = 0; i < cape0.Length; i++) { var v = cape0[i]; float u = Mathf.Clamp01((cTop - v.y) / cLen), f = u * 16; int k = Mathf.Min(15, (int)f); f -= k; cape1[i] = new Vector3(v.x * (1 + u * (.15f + flut * .25f)) + sx * u * u + Mathf.Sin(T * fr * 1.3f + u * 5 + v.x * 4) * .05f * u * flut, cTop + Mathf.Lerp(cy[k], cy[k + 1], f), v.z + Mathf.Lerp(cz[k], cz[k + 1], f)); }
            cape.vertices = cape1; cape.RecalculateNormals(); cape.bounds = new Bounds(Vector3.zero, Vector3.one * 12);
        }
    }
}
