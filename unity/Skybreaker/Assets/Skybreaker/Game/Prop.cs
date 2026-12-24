using UnityEngine;

namespace Skybreaker
{
    /// <summary>Something a hero can pick up and throw: a car, a piece of a building, a slab of street.</summary>
    public sealed class Prop
    {
        public enum State { Rest, Held, Fly }
        public enum Kind { Car, Piece, Slab }
        public Kind kind; public State state; public string label;
        public Transform t; public float radius, half, mass; public Vector3 vel, spin; public bool burnt, touched; public float age; int hits;
        MeshRenderer mr;
        readonly World w;
        public Prop(World w, Kind k, GameObject g, float r, float h, float m, string label) { this.w = w; kind = k; t = g.transform; radius = r; half = h; mass = m; mr = g.GetComponent<MeshRenderer>(); this.label = label; }
        public Vector3 Pos { get => t.position; set => t.position = value; }

        public void Launch(Vector3 v, Vector3 s) { state = State.Fly; vel = v; spin = s; age = 0; hits = 0; touched = true; }
        public void Burn()
        {
            if (burnt || kind != Kind.Car) return; burnt = true;
            var b = new MaterialPropertyBlock(); b.SetVector(Art.Tint, new Vector4(.02f, .02f, .02f, 1)); mr.SetPropertyBlock(b);
            w.fx.Explosion(Pos, 1); w.sound.Boom(Pos, .8f); int n = w.city.DestroySphere(Art.F(Pos), 2.5f); w.Impulse(Pos, 10, 16, this); w.scenery.Break(Pos, 6, Vector3.zero); w.Score(25 + n);
        }
        public void Update(float dt)
        {
            if (state != State.Fly) return;
            age += dt; Vector3 p = Pos; bool wet = w.city.IsWater(p.x, p.z) && p.y < w.city.waterLevel + half * .5f;
            if (wet) { vel *= Mathf.Exp(-2.5f * dt); vel.y -= 4.4f * dt; } else vel.y -= 22 * dt;
            float sp = vel.magnitude; int steps = Mathf.Min(16, 1 + Mathf.FloorToInt(sp * dt / 1.2f)); float h = dt / steps; bool floor = false;
            for (int s = 0; s < steps; s++)
            {
                p += vel * h;
                if (sp > 15)
                {
                    float R = radius * .8f + Mathf.Min(3, Mathf.Sqrt(mass) * sp * .004f); int n = w.city.DestroySphere(Art.F(p), R);
                    if (n > 0)
                    {
                        if (hits == 0) { w.city.DamageSphere(Art.F(p), R, Mathf.Clamp(mass * sp / 400, 1, 5)); w.sound.Crunch(p, 1); w.fx.Shake(p, Mathf.Min(1, mass * sp / 1500)); for (int i = 0; i < 6; i++) w.fx.Puff(p, 1.3f); }
                        hits += n; w.Score(n); w.push = vel; vel *= Mathf.Pow(.92f, n / Mathf.Sqrt(mass / 3 + .2f)); sp = vel.magnitude; if (sp > 25) Burn();
                    }
                }
                else if (w.city.CellAt(Art.F(p)) >= 0) { p -= vel * h; vel = new Vector3(-vel.x * .3f, vel.y, -vel.z * .3f); sp = vel.magnitude; }
                float g = w.city.Support(p.x, p.z, p.y, 3, out bool water); if (water) g = w.city.GroundHeight(p.x, p.z);
                if (p.y < g + half)
                {
                    p.y = g + half; floor = true; float vy = -vel.y;
                    if (vy > 20 && !wet) { w.fx.Crater(p.x, p.z, Mathf.Clamp(Mathf.Sqrt(mass) * vy * .03f, 1.5f, 6)); w.sound.Boom(p, .4f); w.scenery.Break(p, radius + 3, vel); for (int i = 0; i < 8; i++) w.fx.Puff(p, 1.2f); if (vy > 40) Burn(); }
                    if (vy > 4 && !wet) { vel = new Vector3(vel.x * .6f, vy * .28f, vel.z * .6f); spin *= .6f; } else { vel.y = Mathf.Max(0, vel.y); float f = Mathf.Exp(-6 * h); vel.x *= f; vel.z *= f; }
                    sp = vel.magnitude;
                }
            }
            Pos = p; float a = spin.magnitude; if (a > .01f) t.rotation = Quaternion.AngleAxis(a * dt * 57.3f, spin / a) * t.rotation;
            if (sp > 18 && p.y < 10) w.scenery.Break(p, radius + 1, vel);
            if (sp > 10) w.HitProps(this, sp);
            if (floor) spin *= Mathf.Exp(-3 * dt);
            if (floor && sp < 3 && age > .3f)
            {   // settle flat
                Quaternion flat = Quaternion.Euler(0, t.eulerAngles.y, 0); if (kind == Kind.Car && t.up.y < 0) flat *= Quaternion.Euler(0, 0, 180);
                t.rotation = Quaternion.Slerp(t.rotation, flat, 1 - Mathf.Exp(-9 * dt)); vel *= Mathf.Exp(-6 * dt); if (age > 1.5f && Quaternion.Angle(t.rotation, flat) < 2 && sp < 1) state = State.Rest;
            }
            if (wet && p.y < w.city.waterLevel - 4) state = State.Rest;
            if (age > 30) state = State.Rest;
        }
    }
}
