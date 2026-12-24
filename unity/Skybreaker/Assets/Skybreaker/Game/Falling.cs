using System.Collections.Generic;
using UnityEngine;

namespace Skybreaker
{
    /// <summary>Building sections on their way down: they tip over a hinge, fall, plough through what is below and break up.</summary>
    public sealed class Falling
    {
        sealed class Body
        {
            public Section s; public bool[] on; public int alive, supK, craters; public Vector3 pos, vel, spin, pivot, axis, pos0; public Quaternion q = Quaternion.identity; public bool hinge; public float t, hitT, ang, angV, limit, arm, dustT;
        }
        const int BATCH = 1000; readonly World w; readonly List<Body> bodies = new List<Body>(); readonly Matrix4x4[] m = new Matrix4x4[BATCH]; readonly Vector4[] tint = new Vector4[BATCH], tile = new Vector4[BATCH]; readonly MaterialPropertyBlock mpb = new MaterialPropertyBlock(); int n;
        public Falling(World w) { this.w = w; }
        public int Count => bodies.Count;
        public void Clear() => bodies.Clear();

        public void Add(Section s)
        {
            if (bodies.Count > 300) return;
            var b = new Body { s = s, alive = s.cells.Length, on = new bool[s.cells.Length], pos = Art.V(s.centre) }; for (int i = 0; i < b.on.Length; i++) b.on[i] = true;
            if (s.leans)
            {
                b.hinge = true; b.pivot = Art.V(s.pivot); b.pos0 = b.pos; b.axis = Vector3.Cross(Vector3.up, Art.V(s.dir)).normalized; b.arm = Mathf.Max(4, b.pos.y - b.pivot.y); b.limit = Random.Range(.38f, .6f);
                w.sound.Groan(b.pivot);
            }
            else { b.vel = new Vector3(Random.Range(-.8f, .8f), s.small ? -1 : -2, Random.Range(-.8f, .8f)); b.spin = Random.insideUnitSphere * (s.small ? 2.5f : .07f); }
            bodies.Add(b); if (s.cells.Length > 40) { w.Score(s.cells.Length * 2); w.Announce("Building down"); w.sound.Collapse(b.pos, Mathf.Clamp01(s.cells.Length / 1500f)); }
        }
        public void Update(float dt)
        {
            var c = w.city;
            for (int k = bodies.Count - 1; k >= 0; k--)
            {
                var b = bodies[k]; b.t += dt; b.dustT -= dt;
                if (b.hinge)
                {
                    b.angV += 22 / b.arm * (Mathf.Sin(b.ang) + b.s.lean) * 1.35f * dt; b.ang += b.angV * dt; b.q = Quaternion.AngleAxis(b.ang * Mathf.Rad2Deg, b.axis); b.pos = b.pivot + b.q * (b.pos0 - b.pivot);
                    int want = Mathf.FloorToInt(Mathf.Clamp01(b.ang / b.limit) * b.s.supports.Length); while (b.supK < want) { int j = b.s.supports[b.supK++]; if (c.alive[j]) c.Kill(j, true); }
                    if (b.ang >= b.limit || b.t > 6) { b.hinge = false; b.spin = b.axis * b.angV; b.vel = Vector3.Cross(b.spin, b.pos - b.pivot); }
                }
                else
                {
                    b.vel.y -= 22 * dt; b.pos += b.vel * dt; float a = b.spin.magnitude; if (a > 1.4f) { b.spin *= 1.4f / a; a = 1.4f; } if (a > 1e-4f) b.q = Quaternion.AngleAxis(a * dt * Mathf.Rad2Deg, b.spin / a) * b.q;
                }
                int gN = 0, bN = 0, gone = 0; Vector3 gs = Vector3.zero, bs = Vector3.zero; var st = c.styles[b.s.from.style]; float show = Mathf.Min(1, 90f / Mathf.Max(1, b.alive));
                for (int i = 0; i < b.on.Length; i++)
                {
                    if (!b.on[i]) continue; var cell = b.s.cells[i]; Vector3 p = b.pos + b.q * Art.V(cell.at); bool crush = false;
                    if (p.y < 14 && p.y - 2 < c.GroundHeight(p.x, p.z)) { crush = true; gN++; gs += p; }
                    if (!crush) { int j = c.CellAt(Art.F(p)); if (j >= 0) { c.Kill(j, true); bN++; bs += p; crush = Random.value < .45f; } }
                    if (!crush) { Push(Matrix4x4.TRS(p, b.q, Vector3.one), cell); continue; }
                    b.on[i] = false; b.alive--; gone++;
                    if (Random.value < show) { Color d = new Color(st.debris.r * cell.tint.r, st.debris.g * cell.tint.g, st.debris.b * cell.tint.b); w.fx.Debris(p + Vector3.up, b.vel * .3f + new Vector3(Random.Range(-8f, 8f), Random.Range(3f, 13f), Random.Range(-8f, 8f)), d, Random.Range(.8f, 2.4f), 0); if (Random.value < .4f) w.fx.Puff(p, 1.6f); }
                }
                if (gN > 0)
                {
                    gs /= gN; float hit = Mathf.Max(0, -b.vel.y); if (b.hitT == 0) b.hitT = b.t; Vector3 r = gs - b.pos;
                    b.spin += new Vector3(r.z, 0, -r.x) * (-.012f * Mathf.Min(hit, 30) * gN / Mathf.Max(20, b.alive + gN)); if (b.vel.y < -24) b.vel.y = Mathf.Lerp(-24, b.vel.y, Mathf.Pow(.992f, gN)); float f = Mathf.Exp(-gN / (float)Mathf.Max(10, b.alive + gN) * 3); b.vel.x *= f; b.vel.z *= f;
                    if (b.dustT <= 0 && hit > 5)
                    {
                        float R = Mathf.Clamp(Mathf.Sqrt(gN) * 3, 5, 26); w.fx.DustWave(new Vector3(gs.x, 1, gs.z), R, Mathf.Min(34, 6 + gN), new Color(.62f, .59f, .54f)); b.dustT = .6f; w.sound.Crunch(gs, Mathf.Clamp01(gN / 30f)); w.scenery.Break(new Vector3(gs.x, 1, gs.z), R, Vector3.zero); w.Impulse(new Vector3(gs.x, 1, gs.z), R, 9, null);
                        if (b.craters < 2 && gN > 6) { b.craters++; w.fx.Crater(gs.x, gs.z, Mathf.Clamp(Mathf.Sqrt(gN) * 1.5f, 3, 10)); }
                    }
                }
                if (bN > 0) { bs /= bN; Vector3 off = b.pos - bs; off.y = 0; if (off.sqrMagnitude > .01f) b.vel += off.normalized * Mathf.Min(3, bN * .15f); float v = b.vel.magnitude; if (v > 16) b.vel *= Mathf.Lerp(16, v, Mathf.Pow(.985f, bN)) / v; }
                if (gone > 0) w.fx.Shake(b.pos, Mathf.Min(1.2f, gone * .02f));
                if (b.alive <= 0 || b.t > 25 || (b.hitT > 0 && b.t - b.hitT > 5 && b.vel.sqrMagnitude < 4)) { if (b.alive > 0) for (int i = 0; i < b.on.Length; i += 1 + b.on.Length / 40) if (b.on[i]) w.fx.Debris(b.pos + b.q * Art.V(b.s.cells[i].at), Vector3.up * 3, Color.gray, 2, 0); bodies.RemoveAt(k); }
            }
            Flush();
        }
        void Push(Matrix4x4 x, Section.Cell c) { m[n] = x; tint[n] = Art.C4(c.tint); tile[n] = CityView.TileOf(c.style, c.tile); if (++n == BATCH) Flush(); }
        void Flush()
        {
            if (n == 0) return; var mesh = w.view.CellMesh();
            mpb.Clear(); mpb.SetVectorArray(Art.Tint, tint); mpb.SetVectorArray(Art.Tile, tile); Graphics.DrawMeshInstanced(mesh, 0, w.view.side, m, n, mpb);
            mpb.Clear(); mpb.SetVectorArray(Art.Tint, tint); mpb.SetVectorArray(Art.Tile, Scenery.PlainTiles); Graphics.DrawMeshInstanced(mesh, 1, w.view.roof, m, n, mpb); n = 0;
        }
    }
}
