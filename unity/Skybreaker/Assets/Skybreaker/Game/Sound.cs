using System;
using UnityEngine;

namespace Skybreaker
{
    /// <summary>First sound set, synthesised at start-up so the project needs no audio files. Swap any of these for recorded clips later.</summary>
    public sealed class Sound
    {
        const int RATE = 44100; readonly AudioClip[] crunch = new AudioClip[4], boom = new AudioClip[3], whoosh = new AudioClip[2], hit = new AudioClip[3]; readonly AudioClip collapse, groan, sonic;
        readonly AudioSource[] pool = new AudioSource[24]; readonly AudioSource wind; int next; float lastCrunch; readonly System.Random rng = new System.Random(11);

        public Sound(Transform parent)
        {
            for (int i = 0; i < 4; i++) { float f = 900 + i * 260; crunch[i] = Clip("crunch", .7f, t => Low(0, f * Mathf.Exp(-t * 4) + 160) * Mathf.Exp(-t * 7) * 1.5f + Grain(t, 90 - i * 10) * Mathf.Exp(-t * 5) * .6f); }
            for (int i = 0; i < 3; i++) { float f = 62 - i * 8; boom[i] = Clip("boom", 1.8f, t => Mathf.Sin(6.283f * (f * t - 14 * t * t * Mathf.Exp(-t * 2))) * Mathf.Exp(-t * 3.2f) * .9f + Low(0, 420 * Mathf.Exp(-t * 3) + 60) * Mathf.Exp(-t * 2.6f) * 1.6f); hit[i] = Clip("hit", .28f, t => Mathf.Sin(6.283f * (110 - i * 12) * t * Mathf.Exp(-t * 5)) * Mathf.Exp(-t * 16) + Low(0, 2400 * Mathf.Exp(-t * 26) + 200) * Mathf.Exp(-t * 24) * 1.3f); }
            for (int i = 0; i < 2; i++) { float d = .45f + i * .2f; whoosh[i] = Clip("whoosh", d, t => { float k = Mathf.Sin(Mathf.PI * Mathf.Clamp01(t / d)); return (Low(0, 300 + 1500 * k) - Low(1, 180)) * k * k * .9f; }); }
            collapse = Clip("collapse", 5.5f, t => Low(0, 170 + 70 * Mathf.Sin(t * 7)) * 2.2f * Mathf.Clamp01(t * 3) * Mathf.Exp(-t * .55f) + Grain(t, 60 * Mathf.Exp(-t * .5f) + 4) * .55f * Mathf.Exp(-t * .5f));
            groan = Clip("groan", 2.2f, t => { float f = 71 + 9 * Mathf.Sin(t * 5) + 4 * Mathf.Sin(t * 13); ph += f / RATE; float s = (ph % 1) * 2 - 1; return Low(1, 520, s) * Mathf.Sin(Mathf.PI * t / 2.2f) * (.6f + .4f * Mathf.Sin(t * 41)) * .6f; });
            sonic = Clip("sonic", 1.6f, t => (t < .012f ? t / .012f : Mathf.Exp(-(t - .012f) * 5)) * (Low(0, 1600 * Mathf.Exp(-t * 6) + 90) * 2 + Mathf.Sin(6.283f * 44 * t) * .6f));
            for (int i = 0; i < pool.Length; i++) { pool[i] = Source(parent, "voice"); }
            wind = Source(parent, "wind"); wind.spatialBlend = 0; wind.loop = true; wind.volume = 0; wind.clip = Loop("wind", 4, t => Low(0, 700) * .8f); wind.Play();
        }
        static AudioSource Source(Transform p, string n) { var g = new GameObject(n); g.transform.SetParent(p, false); var a = g.AddComponent<AudioSource>(); a.playOnAwake = false; a.spatialBlend = 1; a.dopplerLevel = 0; a.rolloffMode = AudioRolloffMode.Logarithmic; a.minDistance = 22; a.maxDistance = 1500; return a; }
        readonly float[] lp = new float[2]; float ph, lastG;
        float Noise() => (float)rng.NextDouble() * 2 - 1;
        float Low(int k, float f) => Low(k, f, Noise());
        float Low(int k, float f, float x) { lp[k] += (x - lp[k]) * (1 - Mathf.Exp(-6.283f * f / RATE)); return lp[k]; }
        float Grain(float t, float perSecond) { if (rng.NextDouble() < perSecond / RATE) lastG = Noise() * 2; lastG *= .985f; return lastG * Noise(); }
        AudioClip Clip(string n, float len, Func<float, float> f)
        {
            lp[0] = lp[1] = ph = lastG = 0; var d = new float[(int)(len * RATE)]; float pk = 1e-4f; int fade = RATE / 60;
            for (int i = 0; i < d.Length; i++) { d[i] = f(i / (float)RATE); if (i > d.Length - fade) d[i] *= (d.Length - i) / (float)fade; pk = Mathf.Max(pk, Mathf.Abs(d[i])); }
            for (int i = 0; i < d.Length; i++) d[i] *= .9f / pk; var c = AudioClip.Create(n, d.Length, 1, RATE, false); c.SetData(d, 0); return c;
        }
        AudioClip Loop(string n, float len, Func<float, float> f)
        {
            lp[0] = lp[1] = 0; int L = (int)(len * RATE), X = RATE / 2; var a = new float[L + X]; for (int i = 0; i < a.Length; i++) a[i] = f(i / (float)RATE); var d = new float[L]; float pk = 1e-4f;
            for (int i = 0; i < L; i++) { float k = i < X ? i / (float)X : 1; d[i] = a[i] * Mathf.Sqrt(k) + (i < X ? a[L + i] * Mathf.Sqrt(1 - k) : 0); pk = Mathf.Max(pk, Mathf.Abs(d[i])); }
            for (int i = 0; i < L; i++) d[i] *= .8f / pk; var c = AudioClip.Create(n, L, 1, RATE, false); c.SetData(d, 0); return c;
        }
        void Play(AudioClip c, Vector3 p, float v, float pitch) { var a = pool[next]; next = (next + 1) % pool.Length; a.transform.position = p; a.clip = c; a.volume = Mathf.Clamp01(v); a.pitch = pitch; a.Play(); }
        static float R(float a, float b) => UnityEngine.Random.Range(a, b);
        public void Crunch(Vector3 p, float k) { if (Time.time - lastCrunch < .05f) return; lastCrunch = Time.time; Play(crunch[UnityEngine.Random.Range(0, 4)], p, .35f + .5f * k, R(.8f, 1.15f)); }
        public void Boom(Vector3 p, float k) => Play(boom[UnityEngine.Random.Range(0, 3)], p, .5f + .5f * k, R(.85f, 1.1f) / (.8f + .3f * k));
        public void Hit(Vector3 p, float k) => Play(hit[UnityEngine.Random.Range(0, 3)], p, .5f + .5f * k, R(.9f, 1.1f) / (.8f + .35f * k));
        public void Whoosh(Vector3 p, float k = .6f) => Play(whoosh[UnityEngine.Random.Range(0, 2)], p, k, R(.85f, 1.2f));
        public void Collapse(Vector3 p, float k) => Play(collapse, p, .6f + .4f * k, R(.8f, 1) * (1.1f - .25f * k));
        public void Groan(Vector3 p) => Play(groan, p, .7f, R(.75f, 1));
        public void Sonic(Vector3 p) => Play(sonic, p, .8f, R(.95f, 1.05f));
        public void Wind(float speed, float dt) { float k = Mathf.Clamp01(speed / 300); wind.volume = Mathf.Lerp(wind.volume, Mathf.Pow(k, .7f) * .5f, 1 - Mathf.Exp(-5 * dt)); wind.pitch = .6f + k * 1.1f; }
    }
}
