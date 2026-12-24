using UnityEngine;

namespace Skybreaker
{
    /// <summary>Player character. Movement rules and numbers are carried over from the browser version (js/hero.js).</summary>
    public sealed class Hero
    {
        enum Mode { Ground, Air }
        const float TAU = Mathf.PI * 2;
        readonly World w; public HeroInfo info; HeroRig rig; HeroData D; public Vector3 pos, vel; Mode mode = Mode.Air;
        float yaw, pitch; Vector3 aim = Vector3.forward, right = Vector3.right, flat = Vector3.forward;   // view directions
        float boostK, dashT, dashCd, hardT, launchT, launchW, landK, grabCd, comboT, dodgeT, dodgeCd, leapK, airCap, hitStop, gait; bool falling, slam, airDash, walkToggle; int combo = 3, set = -1, dodgeDir;
        // action
        string act; float actT, impact, actLen, lunge; bool fired; Vector3 target; bool queued; float actYaw; bool hasYaw;
        Prop held; float holdT, liftT, load; Vector3 holdFrom; float tapA = -1, tapD = -1;
        float face; Quaternion body = Quaternion.identity; Vector3 lean, lastVel; float flyK, bank, turnRate, lastDir;
        // camera
        float camDist = 8, lift = 1.6f, clear = 1e9f, fov = 72; Vector3 lag;

        public Hero(World w) { this.w = w; }
        bool Leaper => !D.flies;
        float Feet => pos.y + D.footY;
        public float Altitude => Mathf.Max(0, Feet - w.city.GroundHeight(pos.x, pos.z));
        public string Controls => "WASD  move     Shift  " + (Leaper ? "sprint" : "boost") + "     Space  " + (Leaper ? "hold to charge a leap" : "up") + (Leaper ? "" : "     C  down") + "\nLeft mouse  punch combo     Right mouse or Q  " + (Leaper ? "pounce" : "smash dash") + "\nF  " + "ground slam     E  grab and throw\nA A / D D  dodge     X  walk";

        static float Ex(float r, float dt) => 1 - Mathf.Exp(-r * dt);
        static float Step(float a, float b, float x) { float t = Mathf.Clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }

        public void Choose(int i)
        {
            var n = HeroInfo.All[i]; if (n == info) return; Drop(); var d = HeroData.Read(Art.Data("hero_" + n.id)); if (rig != null) { pos.y += D.footY - d.footY; rig.Dispose(); }
            info = n; D = d; rig = new HeroRig(d, w.transform); act = null; slam = false; dashT = 0; falling = Leaper; leapK = 0;
            w.fx.AddRing(pos, Vector3.up, .5f, 7, .45f, .85f, n.accent); w.sound.Whoosh(pos);
        }
        public void Teleport(Vector3 p, float yawDeg) { pos = p; vel = Vector3.zero; yaw = yawDeg; face = yawDeg * Mathf.Deg2Rad; mode = Mode.Air; Basis(); }
        void Basis() { var q = Quaternion.Euler(-pitch, yaw, 0); aim = q * Vector3.forward; right = Quaternion.Euler(0, yaw, 0) * Vector3.right; flat = Quaternion.Euler(0, yaw, 0) * Vector3.forward; }

        /* ---------- actions ---------- */
        void Begin(string clip, float rate, bool legs, bool turn)
        {
            act = clip; actT = 0; fired = false; queued = false; lunge = 0; impact = rig.Play(clip, legs ? 1 : 0, rate); actLen = D.clips[clip].Length / rate; hasYaw = turn; actYaw = Mathf.Atan2(flat.x, flat.z);
        }
        void Punch()
        {
            if (held != null) { Grab(); return; }
            if (act != null) { if (act.StartsWith("punch") || act.StartsWith("air")) queued = true; return; }
            if (slam || hardT > .3f) return;
            bool flying = mode == Mode.Air && vel.magnitude > 40 && !Leaper;
            combo = comboT > 0 && !flying ? (combo + 1) % 4 : 0; comboT = 1; if (combo == 0) set++;
            string c = flying ? "flypunch" : mode == Mode.Air && rig.Has("air0") ? "air" + combo : "punch" + (rig.Has("punch10") ? set % 3 : 0) + combo;
            bool still = mode == Mode.Air || new Vector2(vel.x, vel.z).magnitude < 3; Begin(c, 1, still, true); w.sound.Whoosh(pos, .35f);
            if (flying) { hasYaw = false; vel += vel.normalized * 25; target = pos + vel.normalized * 4; }
            else if (Target(mode == Mode.Ground ? 9 : 12, out target)) { Vector3 to = target - pos; float d = to.magnitude; if (mode == Mode.Ground) to.y = 0; if (d > 2.6f) lunge = Mathf.Min(90, (d - 1.8f) / Mathf.Max(.06f, impact)); actYaw = Mathf.Atan2(to.x, to.z); target = pos + to.normalized * d; }
            else target = pos + aim * 2.5f;
        }
        bool Target(float reach, out Vector3 at)
        {
            var p = w.NearestProp(pos, aim, reach); if (p != null && Vector3.Dot((p.Pos - pos).normalized, aim) > .45f) { at = p.Pos; return true; }
            int c = w.city.NearestCell(Art.F(pos + aim * 3.5f), 6); at = Vector3.zero; if (c < 0) return false; at = Art.V(w.city.Centre(c)); Vector3 d = at - pos; if (mode == Mode.Ground && at.y < pos.y + D.footY) return false; return Vector3.Dot(d.normalized, aim) > .3f;
        }
        void PunchLands()
        {
            bool last = act == "flypunch" || act[act.Length - 1] == '3'; Vector3 dir = (target - pos).normalized; if (dir.sqrMagnitude < .5f) dir = aim; Vector3 p = pos + dir * Mathf.Min(3f, Vector3.Distance(target, pos)); float R = last ? 2.6f + D.punch * .24f : .6f + D.punch * .09f;
            w.push = dir * (last ? 70 : 35); int n = w.city.DestroySphere(Art.F(p), R); if (last) n += w.city.DamageSphere(Art.F(p + dir * 3), R * .8f, 2); var o = w.NearestProp(p, dir, 3.2f); bool hit = n > 0; w.fx.Broken(w.city, w.push);
            if (o != null && (o.Pos - p).magnitude < o.radius + 2.6f) { hit = true; o.Launch(dir * (last ? 95 : 42) + Vector3.up * (last ? 16 : 9), Random.insideUnitSphere * 6); if (last) o.Burn(); }
            if (hit || last)
            {
                w.sound.Hit(p, last ? 1 : .5f); w.fx.AddRing(p, dir, .3f, last ? 7 : 3, .22f, .8f, last ? info.accent : Color.white); w.fx.Sparks(p, last ? 14 : 5, Color.Lerp(info.accent, Color.white, .4f)); for (int i = 0; i < (last ? 6 : 2); i++) w.fx.Puff(p, .8f);
                w.fx.shake = Mathf.Max(w.fx.shake, last ? .55f : .18f); hitStop = hit ? (last ? .07f : .03f) : 0; w.Score(n * 2 + (o != null ? 10 : 0));
                if (last) { w.sound.Boom(p, .5f); w.scenery.Break(p, 7, dir * 40); w.Impulse(p, 9, 14, o); }
            }
            vel *= act == "flypunch" ? .7f : lunge > 0 ? .25f : .6f; lunge = 0;
        }
        void Smash()
        {
            if (dashCd > 0 || slam) return; act = null; rig.Stop(); mode = Mode.Air; hardT = 0; launchT = 0;
            if (Leaper) { if (airDash) return; airDash = true; airCap = 70; falling = true; Vector3 a = aim; a.y = Mathf.Min(a.y, .25f); vel = a.normalized * 125; } else { falling = false; vel = aim * Mathf.Max(D.boost * .8f, vel.magnitude); }
            dashCd = .55f; dashT = .28f; rig.Restart("dash"); w.sound.Whoosh(pos, .9f); w.fx.AddRing(pos + aim * 2, aim, .5f, 6, .35f, .6f, info.accent);
        }
        void Slam()
        {
            if (slam) return;
            if (mode == Mode.Ground) { if (act == null || act.StartsWith("punch")) { Begin("stomp", 1, true, false); vel *= .2f; } return; }
            act = null; rig.Stop(); slam = true; dashT = 0; falling = false; w.sound.Whoosh(pos, .9f);
        }
        void Shockwave(Vector3 p, float R)
        {
            float g = w.city.GroundHeight(p.x, p.z); bool wet = w.city.IsWater(p.x, p.z); Vector3 c = new Vector3(p.x, (wet ? w.city.waterLevel : g) + .5f, p.z); w.push = Vector3.up * 20;
            w.fx.AddRing(c + Vector3.up * .5f, Vector3.up, 2, R * 1.4f, 1.1f, .9f, Color.white); w.fx.AddRing(c + Vector3.up, Vector3.up, 1, R * .8f, .7f, .8f, info.accent); w.fx.DustWave(c, R, 60, wet ? new Color(.8f, .9f, .95f) : new Color(.66f, .62f, .56f));
            int n = w.city.DestroySphere(Art.F(c), R * .35f); w.fx.Broken(w.city, w.push); w.Impulse(c, R * 1.3f, 55, null); n += w.scenery.Break(c, R * .9f, Vector3.up * 20); w.fx.Crater(c.x, c.z, R * .24f); w.sound.Boom(c, 1); w.fx.shake = Mathf.Max(w.fx.shake, 1.5f); w.Score(100 + n * 2);
            for (int i = 0; i < 26 && !wet; i++) w.fx.Debris(c + Random.insideUnitSphere * R * .2f, new Vector3(Random.Range(-1f, 1f) * R * .6f, Random.Range(8f, 24f), Random.Range(-1f, 1f) * R * .6f), new Color(.2f, .19f, .18f), Random.Range(.6f, 2.2f), 0);
        }
        void Grab()
        {
            if (held != null) { if (act == null || !act.StartsWith("throw")) Begin(mode == Mode.Air && rig.Has("throwair") ? "throwair" : "throw", 1, mode == Mode.Air || vel.magnitude < 3, true); return; }
            if (grabCd > 0 || act != null) return; grabCd = .25f; Prop p = Reach(out int cell, out bool ground);
            if (p == null && cell >= 0) p = w.TearPiece(cell, pos, D.punch >= 9 ? 3 : 2); if (p == null && ground) p = w.TearGround(pos + flat * 3, D.brute ? 5 : 3.8f); if (p == null) return;
            held = p; p.state = Prop.State.Held; holdFrom = p.Pos; holdT = 0; float str = D.punch / 9; load = Mathf.Clamp01(p.mass / (14 * str)); liftT = Mathf.Clamp(.2f + p.mass * .05f / str, .2f, .95f); Begin(mode == Mode.Air && rig.Has("grabair") ? "grabair" : "grab", 1, mode == Mode.Air || vel.magnitude < 3, true); landK = Mathf.Max(landK, .5f);
        }
        Prop Reach(out int cell, out bool ground)
        {
            ground = false; cell = -1; var p = w.NearestProp(pos + aim, aim, 6); if (p != null) return p;
            float t = w.city.Raycast(Art.F(pos), Art.F(aim), 8); if (t >= 0) cell = w.city.CellAt(Art.F(pos + aim * (t + .3f))); if (cell < 0) { int c = w.city.NearestCell(Art.F(pos + aim * 3), 5.5f); if (c >= 0 && Vector3.Dot(Art.V(w.city.Centre(c)) - pos, aim) > 0 && (mode == Mode.Air || w.city.Centre(c).y > Feet)) cell = c; }
            if (cell < 0) ground = !w.city.IsWater(pos.x, pos.z) && Altitude < 7; return null;
        }
        public string Hint()
        {
            if (held != null) return "E  throw the " + held.label; if (act != null || slam) return null; var p = Reach(out int cell, out bool ground); if (p != null) return "E  grab the " + p.label; if (cell >= 0) return "E  rip out a piece of the building"; return ground && mode == Mode.Ground ? "E  tear up the ground" : null;
        }
        void Throw()
        {
            if (held == null) return; var p = held; held = null; float str = D.punch / 9, speed = D.throwSpeed * Mathf.Clamp(1.25f / (1 + p.mass * .05f / str), .42f, 1.2f) + Mathf.Max(0, Vector3.Dot(vel, aim)) * .9f;
            Vector3 o = w.CameraPos + aim * (Vector3.Distance(w.CameraPos, pos) + 1.5f); float t = w.city.Raycast(Art.F(o), Art.F(aim), 1600); if (aim.y < -1e-4f) { float g = -o.y / aim.y; if (g > 0 && (t < 0 || g < t)) t = g; } if (t < 0) t = 1200;
            Vector3 d = o + aim * t - p.Pos, v; float hx = new Vector2(d.x, d.z).magnitude;
            if (hx < 1) v = d.normalized * speed; else { const float G = 22; float s2 = speed * speed, q = s2 * s2 - G * (G * hx * hx + 2 * d.y * s2), a = q >= 0 ? Mathf.Atan((s2 - Mathf.Sqrt(q)) / (G * hx)) : Mathf.PI / 4; v = new Vector3(d.x / hx * Mathf.Cos(a), Mathf.Sin(a), d.z / hx * Mathf.Cos(a)) * speed; }
            p.Launch(v, Vector3.Cross(Vector3.up, v.normalized) * (7 / Mathf.Sqrt(p.mass + .5f)) + Random.insideUnitSphere); w.sound.Whoosh(pos, 1); w.fx.shake = Mathf.Max(w.fx.shake, .3f);
        }
        public void Drop() { if (held == null) return; held.Launch(vel * .5f, Vector3.zero); held = null; }
        void Dodge(int dir) { if (dodgeCd > 0 || slam || dashT > 0 || hardT > .3f) return; dodgeT = .4f; dodgeCd = .7f; dodgeDir = dir; vel += right * dir * (mode == Mode.Ground ? 20 : 52); w.sound.Whoosh(pos, .5f); }

        /* ---------- movement ---------- */
        public void Update(float dt)
        {
            yaw += Input.GetAxisRaw("Mouse X") * 2.2f; pitch = Mathf.Clamp(pitch + Input.GetAxisRaw("Mouse Y") * 2.2f, -86, 86); Basis();
            if (hitStop > 0) { hitStop -= dt; dt *= .1f; }
            if (Input.GetMouseButtonDown(0)) Punch(); if (Input.GetMouseButtonDown(1) || Input.GetKeyDown(KeyCode.Q)) Smash(); if (Input.GetKeyDown(KeyCode.F) || Input.GetKeyDown(KeyCode.Z)) Slam(); if (Input.GetKeyDown(KeyCode.E)) Grab(); if (Input.GetKeyDown(KeyCode.X)) walkToggle = !walkToggle;
            if (Input.GetKeyDown(KeyCode.A)) { if (Time.time - tapA < .26f) Dodge(-1); tapA = Time.time; } if (Input.GetKeyDown(KeyCode.D)) { if (Time.time - tapD < .26f) Dodge(1); tapD = Time.time; }
            float mx = (Input.GetKey(KeyCode.D) ? 1 : 0) - (Input.GetKey(KeyCode.A) ? 1 : 0), mz = (Input.GetKey(KeyCode.W) ? 1 : 0) - (Input.GetKey(KeyCode.S) ? 1 : 0), my = (Input.GetKey(KeyCode.Space) ? 1 : 0) - (Input.GetKey(KeyCode.C) ? 1 : 0); bool boost = Input.GetKey(KeyCode.LeftShift) || Input.GetKey(KeyCode.RightShift);
            dashCd -= dt; grabCd -= dt; dodgeCd -= dt; dashT -= dt; dodgeT -= dt; hardT -= dt; launchW -= dt; if (act == null) comboT -= dt;
            if (act != null)
            {
                actT += dt; if (lunge > 0 && !fired) { Vector3 to = target - pos; if (mode == Mode.Ground) to.y = 0; vel = to.normalized * lunge; }
                if (!fired && impact > 0 && actT >= impact) { fired = true; if (act.StartsWith("throw")) Throw(); else if (act == "stomp") { landK = 1; Shockwave(new Vector3(pos.x, Feet, pos.z), D.slam * .55f); if (Feet > 2) w.city.DestroySphere(new F3(pos.x, Feet - 1, pos.z), 2.4f); } else if (!act.StartsWith("grab")) PunchLands(); }
                if (queued && fired && actT > impact + .12f) { act = null; Punch(); } else if (actT >= actLen) act = null;
            }
            if (!Leaper && falling && (my > 0 || boost)) falling = false; if (Leaper && mode == Mode.Air) falling = !slam && dashT <= 0;
            float speed0 = vel.magnitude;
            if (mode == Mode.Ground) OnGround(dt, mx, mz, boost, my > 0); else InAir(dt, mx, mz, my, boost);
            if (speed0 < 300 && vel.magnitude >= 300) { w.sound.Sonic(pos); w.fx.AddRing(pos, vel.normalized, 1, 22, .6f, .8f, Color.white); w.fx.shake = Mathf.Max(w.fx.shake, .6f); }
            Move(dt); Carry(dt); Animate(dt);
        }
        void OnGround(float dt, float mx, float mz, bool boost, bool up)
        {
            Vector3 u = flat * mz + right * mx; float il = Mathf.Min(1, u.magnitude); if (il > .01f) u.Normalize();
            if (Leaper)
            {
                if (up && hardT < .35f && held == null) { leapK = Mathf.Min(1, leapK + dt / .75f); il *= .25f; }
                else if (leapK > 0) { Leap(leapK, u, il); return; }
            }
            else if (launchT > 0) { launchT -= dt; if (launchT <= 0) { mode = Mode.Air; launchW = .5f; vel.y = 18 + D.power * 1.4f; for (int i = 0; i < 6; i++) w.fx.Puff(new Vector3(pos.x, Feet + .3f, pos.z), .9f); w.sound.Whoosh(pos); return; } }
            else if (up && hardT < .35f && act != "stomp") { launchT = .13f; landK = .7f; }
            if (hardT > .35f) il = 0; bool walk = walkToggle; boostK = boost && il > .1f && !walk ? Mathf.Min(1, boostK + dt / .8f) : Mathf.Max(0, boostK - dt * 2); float heavy = held != null ? load : 0;
            float want = il > .05f ? (walk ? 2.6f * D.scale : Mathf.Lerp(D.run, D.sprint, boostK * (1 - heavy))) * (1 - heavy * .55f) : 0; if (act == "stomp" || (act != null && act.StartsWith("punch") && lunge <= 0)) want *= .25f; if (lunge > 0 && !fired) return;
            Vector3 h = new Vector3(vel.x, 0, vel.z), d = u * want - h; float acc = want > h.magnitude ? 34 + 40 * boostK + 16 : 46; h += Vector3.ClampMagnitude(d, acc * dt); vel = new Vector3(h.x, vel.y - 45 * dt, h.z);
        }
        void Leap(float k, Vector3 u, float il)
        {
            float f = 20 + 58 * k; mode = Mode.Air; falling = true; leapK = 0; airDash = false; launchW = .35f + .3f * k; act = null; Vector3 h = il > .05f ? u * f : flat * f * .55f; vel = new Vector3(h.x, 36 + 80 * k, h.z); airCap = f + 8; rig.Restart("leapup");
            Vector3 p = new Vector3(pos.x, Feet + .3f, pos.z); w.fx.AddRing(p, Vector3.up, .5f, 6 + 14 * k, .5f, .8f, info.accent); for (int i = 0; i < 4 + 10 * k; i++) w.fx.Puff(p, 1 + k); if (k > .6f) { if (p.y < 2) w.fx.Crater(p.x, p.z, 2 + 2 * k); w.Impulse(p, 6 + 8 * k, 14, null); w.sound.Boom(p, .4f); w.fx.shake = Mathf.Max(w.fx.shake, .7f * k); } w.sound.Whoosh(pos, .9f);
        }
        void InAir(float dt, float mx, float mz, float my, bool boost)
        {
            Vector3 u = aim * mz + right * mx + Vector3.up * my; float il = Mathf.Min(1, u.magnitude); if (il > .01f) u.Normalize(); braking = false;
            boostK = boost && il > .05f && !falling ? Mathf.Min(1, boostK + dt / (D.brute ? .75f : .55f)) : Mathf.Max(0, boostK - dt * 1.4f);
            if (dashT > 0) return; if (slam) { float q = Mathf.Exp(-6 * dt); vel = new Vector3(vel.x * q, Mathf.Min(vel.y - 700 * dt, -140), vel.z * q); return; } if (lunge > 0 && !fired && act != null) return;
            if (falling)
            {
                float cap = Leaper ? Mathf.Max(D.run, airCap) : D.run; vel.y -= (Leaper && vel.y < 0 ? 46 : 32) * dt; Vector3 h = new Vector3(vel.x, 0, vel.z) + (flat * mz + right * mx) * (Leaper ? 48 : 22) * dt; float hs = h.magnitude; if (hs > cap) h *= Mathf.Lerp(1, cap / hs, Leaper ? Ex(5, dt) : 1); vel = new Vector3(h.x, vel.y, h.z); return;
            }
            float s = vel.magnitude;
            if (il > .05f)
            {
                float max = Mathf.Lerp(D.cruise, D.boost, Mathf.Pow(boostK, 1.6f)) * il * (held != null ? 1 - load * .55f : 1); Vector3 v = s < 1.5f ? u : vel / s; float c = Mathf.Clamp(Vector3.Dot(v, u), -1, 1);
                if (c < -.35f && s > 25) { braking = true; s = Mathf.Max(0, s - (140 + D.accel * .7f) * dt); }
                else
                {
                    float a = Mathf.Acos(c), turn = Mathf.Min(a, D.turn * (1 + 3.2f * (1 - Step(0, D.cruise * 1.2f, s))) * (boostK > .5f ? .6f : 1) * dt);
                    if (a > 1e-4f) { v = Vector3.RotateTowards(v, u, turn, 0).normalized; s *= 1 - turn * (.18f + .3f * Step(D.cruise, D.boost, s)); }
                    if (s < max) s = Mathf.Min(max, s + D.accel * (1 + 2.4f * boostK) * (1 - .55f * s / max * (s / max)) * dt); else s = Mathf.Max(max, s - (55 + (s - max) * 1.1f) * dt);
                }
                vel = v * s;
            }
            else if (s > 0) vel *= Mathf.Max(0, s * Mathf.Exp(-1.1f * dt) - (10 + (s < 12 ? 14 : 0)) * dt) / s;
            float under = w.city.Support(pos.x, pos.z, Feet, 5, out bool water);
            if (!water && il <= .05f && vel.sqrMagnitude < 9 && Feet - under < 2.2f) vel.y = Mathf.Lerp(vel.y, -3.5f, Ex(4, dt));
            if (!water && vel.y < -4 && boostK < .3f && new Vector2(vel.x, vel.z).magnitude < 38) { float cap = Mathf.Sqrt(150 * Mathf.Max(0, Feet - under - .15f)) + 3; if (-vel.y > cap) vel.y = -cap; }
        }
        bool braking;
        bool Solid(float x, float y, float z) => w.city.CellAt(new F3(x, y, z)) >= 0;
        bool Body(Vector3 p) => Solid(p.x, p.y + D.footY + .15f, p.z) || Solid(p.x, p.y, p.z) || Solid(p.x, p.y + D.headY, p.z);
        void Move(float dt)
        {
            float sp = vel.magnitude; int n = Mathf.Min(14, 1 + Mathf.FloorToInt(sp * dt / 1.5f)); float h = dt / n; bool ground = mode == Mode.Ground, smash = !ground && ((sp > 26 && !Leaper) || dashT > 0 || slam); float R = D.radius * (dashT > 0 ? 1.6f : 1) * (sp > D.boost * .6f ? 1.25f : 1);
            for (int i = 0; i < n; i++)
            {
                Vector3 old = pos; pos += vel * h;
                if (smash) { int k = w.city.DestroySphere(Art.F(pos), R); if (k > 0) { vel *= Mathf.Pow(.997f, k); w.fx.shake = Mathf.Max(w.fx.shake, Mathf.Min(.45f, k * .03f)); w.sound.Crunch(pos, Mathf.Min(1, .3f + k * .08f)); w.Score(k); } if (pos.y < 14 && i == 0) { w.scenery.Break(pos, 3, vel); w.Impulse(pos, 3.5f, sp * .4f, held); } }
                else if (ground)
                {
                    float hs = new Vector2(vel.x, vel.z).magnitude;
                    if (hs > .1f)
                    {
                        float fx = vel.x / hs * .6f * D.scale, fz = vel.z / hs * .6f * D.scale, y = pos.y + .35f * D.scale;
                        if (Solid(pos.x + fx, y, pos.z + fz) || Solid(pos.x + fx, Feet + .5f, pos.z + fz))
                        {
                            if (hs > 24) { int k = w.city.DestroySphere(new F3(pos.x + fx * 1.6f, y, pos.z + fz * 1.6f), 1.25f); if (k > 0) { vel.x *= .9f; vel.z *= .9f; w.sound.Crunch(pos, .6f); w.fx.shake = Mathf.Max(w.fx.shake, .25f); w.Score(k); } }
                            else { float X = pos.x, Z = pos.z; pos.x = old.x; pos.z = old.z; if (!Solid(X + fx, y, old.z)) pos.x = X; else vel.x = 0; if (!Solid(old.x, y, Z + fz)) pos.z = Z; else vel.z = 0; }
                        }
                    }
                }
                else if (Body(pos)) { Vector3 q = pos; pos = old; if (!Body(new Vector3(q.x, pos.y, pos.z))) pos.x = q.x; else vel.x = 0; if (!Body(new Vector3(pos.x, q.y, pos.z))) pos.y = q.y; else vel.y = 0; if (!Body(new Vector3(pos.x, pos.y, q.z))) pos.z = q.z; else vel.z = 0; }
                bool wet = w.city.IsWater(pos.x, pos.z); float g = wet ? w.city.waterLevel : w.city.GroundHeight(pos.x, pos.z);
                if (!ground && Feet < g)
                {
                    pos.y = g - D.footY; if (slam && !wet) { Land(vel.y); break; }
                    if (slam) { slam = false; Shockwave(pos, D.slam * .7f); vel = new Vector3(0, 12, 0); } else vel.y = Mathf.Max(0, vel.y);
                    if (Leaper && wet && Input.GetKey(KeyCode.Space)) { vel = new Vector3(flat.x * 45, 58, flat.z * 45); airCap = 50; airDash = false; launchW = .4f; }
                }
            }
            if (mode == Mode.Ground) Bump();
            float sup = w.city.Support(pos.x, pos.z, Feet, 4, out bool water);
            if (mode == Mode.Ground) { if (water) { mode = Mode.Air; vel.y = Mathf.Max(vel.y, 4); } else if (Feet - sup > 2.2f) { mode = Mode.Air; falling = true; } else if (Feet <= sup) { pos.y = sup - D.footY; vel.y = 0; } }
            else if (!slam && dashT <= 0 && launchW <= 0 && !water && Feet - sup < .35f && vel.y <= .5f && (Leaper || (!Input.GetKey(KeyCode.Space) && new Vector2(vel.x, vel.z).magnitude < 38))) { pos.y = sup - D.footY; Land(Mathf.Min(vel.y, lastVel.y)); }
            float lim = w.city.Half + 250; pos.x = Mathf.Clamp(pos.x, -lim, lim); pos.z = Mathf.Clamp(pos.z, -lim, lim); if (pos.y > 1100) { pos.y = 1100; vel.y = Mathf.Min(0, vel.y); }
        }
        /// <summary>Cars and rubble are solid: walk up to them and you stop, sprint into them and they fly.</summary>
        void Bump()
        {
            float hs = new Vector2(vel.x, vel.z).magnitude; if (hs < .2f) return;
            foreach (var o in w.props)
            {
                if (o == held || o.state != Prop.State.Rest) continue; Vector3 d = pos - o.Pos; float far = o.radius + .6f; if (Mathf.Abs(d.x) > far || Mathf.Abs(d.z) > far || Feet > o.Pos.y + o.half) continue;
                // cars are longer than wide: compare in the car's own directions
                Vector3 l = Quaternion.Inverse(o.t.rotation) * new Vector3(d.x, 0, d.z); float hx = (o.kind == Prop.Kind.Car ? o.radius * .48f : o.radius * .8f) + .4f * D.scale, hz = (o.kind == Prop.Kind.Car ? o.radius : o.radius * .8f) + .3f; if (Mathf.Abs(l.x) > hx || Mathf.Abs(l.z) > hz) continue;
                if (hs > 24) { o.Launch(vel * (1.1f / (1 + o.mass * .03f)) + Vector3.up * hs * .25f, Random.insideUnitSphere * 5); vel *= .85f; w.sound.Crunch(o.Pos, .9f); w.fx.shake = Mathf.Max(w.fx.shake, .3f); w.Score(10); return; }
                Vector3 push = hx - Mathf.Abs(l.x) < hz - Mathf.Abs(l.z) ? new Vector3(Mathf.Sign(l.x) * hx - l.x, 0, 0) : new Vector3(0, 0, Mathf.Sign(l.z) * hz - l.z); push = o.t.rotation * push; push.y = 0; pos += push;
                Vector3 n = push.normalized; float into = Vector3.Dot(vel, n); if (into < 0) vel -= n * into;
            }
        }
        void Land(float vy)
        {
            float imp = -vy; mode = Mode.Ground; falling = false; vel.y = 0; launchW = 0; airDash = false; airCap = 0; landK = Mathf.Max(landK, Mathf.Clamp(imp / 40, .15f, 1)); Vector3 p = new Vector3(pos.x, Feet + .3f, pos.z);
            if (slam) { slam = false; hardT = .95f; vel = Vector3.zero; rig.Restart("hardland"); Shockwave(p, D.slam); }
            else if (imp > 55) { hardT = Leaper ? .32f : .8f; rig.Restart("hardland"); vel.x *= .2f; vel.z *= .2f; if (Feet < 2.5f) w.fx.Crater(p.x, p.z, 2 + imp * .02f); for (int i = 0; i < 10; i++) w.fx.Puff(p, 1.4f); w.Impulse(p, 10, 12 + imp * .1f, null); w.sound.Boom(p, .5f); w.fx.shake = Mathf.Max(w.fx.shake, .6f); if (imp > 95 && !(Leaper && Feet > 2.5f)) Shockwave(p, D.slam * .5f); }
            else if (imp > 10) { for (int i = 0; i < 4; i++) w.fx.Puff(p, .7f); w.sound.Hit(p, .2f); }
            Vector2 h = new Vector2(vel.x, vel.z); if (h.magnitude > D.sprint) { h = h.normalized * D.sprint; vel.x = h.x; vel.z = h.y; }
        }
        void Carry(float dt)
        {
            if (held == null) return; holdT += dt; float k = Step(0, liftT, holdT); Vector3 at = pos + body * new Vector3(0, Mathf.Max(1.3f, D.headY + .6f) + held.half + .3f, 0); held.Pos = Vector3.Lerp(holdFrom, at, k); held.t.rotation = Quaternion.Slerp(held.t.rotation, Quaternion.Euler(0, yaw, 0), Ex(10 / Mathf.Sqrt(1 + held.mass * .2f), dt));
            if (vel.magnitude > 8 && k >= 1) { int n = w.city.DestroySphere(Art.F(held.Pos), held.radius * .8f); if (n > 0) { w.sound.Crunch(held.Pos, .6f); w.Score(n); if (vel.magnitude > 60) held.Burn(); } }
        }

        /* ---------- animation ---------- */
        void Animate(float dt)
        {
            bool air = mode == Mode.Air; float sp = vel.magnitude, hs = new Vector2(vel.x, vel.z).magnitude; bool big = held != null;
            float fT = air && !falling && !slam ? (dashT > 0 ? 1 : Step(14, 50, sp)) : 0; if (big) fT = Mathf.Min(fT, .3f); if (braking) fT = 0; if (act != null && act != "flypunch") fT = Mathf.Min(fT, .35f); flyK = Mathf.Lerp(flyK, fT, Ex(dashT > 0 ? 12 : 5, dt));
            float run = Step(2.5f, D.run * .8f, hs), spk = Step(D.run * 1.1f, D.sprint * .8f, hs), go = Step(.3f, 1.6f, hs), stride = 2 * Mathf.Lerp(.8f, 2.3f, run) * D.scale * (1 + spk * 1.6f); if (!air) gait = Mathf.Repeat(gait + hs * dt / stride, 1);
            float g = air ? 0 : 1, hard = !air && hardT > .15f ? 1 : 0; g *= 1 - hard; float sl = slam ? 1 : 0, ds = dashT > 0 && !slam ? 1 : 0, fall = air && falling && ds == 0 && sl == 0 ? 1 : 0, free = air ? 1 - Mathf.Max(sl, Mathf.Max(ds, fall)) : 0, br = braking ? 1 : 0;
            rig.Base("idle", g * (1 - go) * (leapK > 0 ? 0 : 1)); rig.Base("walk", g * go * (1 - run)); rig.Base("run", g * go * run * (1 - spk)); rig.Base("sprint", g * go * run * spk); rig.Phase("walk", gait); rig.Phase("run", gait); rig.Phase("sprint", gait);
            rig.Base("hardland", hard, 24); rig.Base("slam", sl, 14); rig.Base("dash", ds, 20); rig.Base("brake", free * br, 8); rig.Base("hover", free * (1 - br) * (1 - flyK), 12); rig.Base("fly", free * (1 - br) * flyK * (1 - boostK), 12); rig.Base("boost", free * (1 - br) * flyK * boostK, 12);
            if (Leaper) { rig.Base("leapcharge", leapK > 0 ? 1 : 0, 14); rig.Base("leapup", fall * (vel.y > -4 ? 1 : 0), 12); rig.Base("leapdown", fall * (vel.y > -4 ? 0 : 1), 6); } else rig.Base("fall", fall, 6);
            if (act == null && held != null) { string c = air && rig.Has("carryair") ? "carryair" : "carry"; if (carry != c) { rig.Play(c, !air && hs < 1 ? 1 : 0, 1, true); carry = c; } } else { if (carry != null && act == null) rig.Stop(); carry = null; }
            // facing
            Vector3 acc = (vel - lastVel) / Mathf.Max(dt, 1e-3f); lastVel = vel; float camYaw = Mathf.Atan2(flat.x, flat.z), want = face, rate = 10; if (act != null && hasYaw) { want = actYaw; rate = 24; } else if (air) want = camYaw; else { if (hs > .8f && hardT <= .35f) want = Mathf.Atan2(vel.x, vel.z); rate = 14; }
            face += Mathf.DeltaAngle(face * Mathf.Rad2Deg, want * Mathf.Rad2Deg) * Mathf.Deg2Rad * Ex(rate, dt); Vector3 a = Vector3.ClampMagnitude(new Vector3(acc.x, 0, acc.z), 120);
            Vector3 ln = air ? (braking ? new Vector3(-vel.x, 0, -vel.z) * .012f : new Vector3(vel.x, 0, vel.z) * .0065f + a * .0016f) : a * .003f + new Vector3(vel.x, 0, vel.z) * .004f; lean = Vector3.Lerp(lean, Vector3.ClampMagnitude(ln, .55f), Ex(6, dt));
            Vector3 up = new Vector3(lean.x, 1, lean.z).normalized, fwd = new Vector3(Mathf.Sin(face), 0, Mathf.Cos(face)); Quaternion q = Quaternion.LookRotation(Vector3.ProjectOnPlane(fwd, up), up);
            float dir = Mathf.Atan2(vel.x, vel.z); if (hs > 6 && dt > 1e-4f) turnRate = Mathf.Lerp(turnRate, Mathf.DeltaAngle(lastDir * Mathf.Rad2Deg, dir * Mathf.Rad2Deg) * Mathf.Deg2Rad / dt, Ex(8, dt)); else turnRate = 0; lastDir = dir;
            if (flyK > .001f && sp > 1)
            {   // lie along the flight path: the body's up axis is the direction of travel, its front looks down
                Vector3 y = vel / sp; float v = Mathf.Abs(y.y); Vector3 z = Vector3.ProjectOnPlane(Vector3.down * (1 - v) + flat * v, y).normalized; bank = Mathf.Lerp(bank, Mathf.Clamp(-turnRate * .5f * Step(10, 60, hs), -1.25f, 1.25f), Ex(5, dt)); q = Quaternion.Slerp(q, Quaternion.LookRotation(z, y) * Quaternion.AngleAxis(bank * Mathf.Rad2Deg, Vector3.up), flyK);
            }
            else bank = Mathf.Lerp(bank, 0, Ex(5, dt));
            body = Quaternion.Slerp(body, q, Ex(act != null || !air ? 14 : 9, dt)); Quaternion show = body; if (dodgeT > 0) { float k = 1 - dodgeT / .4f, e = k * k * (3 - 2 * k); show *= air ? Quaternion.AngleAxis(-dodgeDir * 360 * e, flyK > .5f ? Vector3.up : Vector3.forward) : Quaternion.AngleAxis(-dodgeDir * Mathf.Sin(k * Mathf.PI) * 20, Vector3.forward); }
            rig.root.transform.SetPositionAndRotation(pos + (air ? Vector3.up * Mathf.Sin(Time.time * 2.2f) * .12f * D.scale * (1 - flyK) : Vector3.zero), show); rig.Update(dt, vel);
        }
        string carry;

        /* ---------- camera ---------- */
        public void Look(float dt)
        {
            float sp = vel.magnitude, sc = D.scale; bool big = held != null, g = mode == Mode.Ground; float want = (5.6f + 1.9f * sc) * (g ? .82f : 1) + Mathf.Min(sp, 350) * .012f + boostK * 1.5f + (big ? 4 + held.radius : 0); camDist = Mathf.Lerp(camDist, want, Ex(4, dt)); lift = Mathf.Lerp(lift, big ? 2.2f + held.radius * .9f : g ? .55f + .6f * sc : 1.6f * Mathf.Sqrt(sc), Ex(5, dt)); lag = Vector3.Lerp(lag, Vector3.ClampMagnitude(vel * .011f, 3.5f), Ex(2.5f, dt));
            Vector3 from = pos - lag + Vector3.up * lift * .6f, to = from - aim * camDist + Vector3.up * lift * .4f, d = to - from; float L = d.magnitude; d /= Mathf.Max(L, .01f); float free = L; if (w.city.CellAt(Art.F(from)) < 0) { float t = w.city.Raycast(Art.F(from), Art.F(d), L + .5f); if (t >= 0) free = Mathf.Max(.9f, t - .5f); }
            clear = Mathf.Min(clear, L); clear = Mathf.Lerp(clear, free, Ex(free < clear ? 30 : 3, dt)); Vector3 c = from + d * Mathf.Min(clear, L); c.y = Mathf.Max(c.y, Mathf.Max(w.city.GroundHeight(c.x, c.z), w.city.IsWater(c.x, c.z) ? w.city.waterLevel : -99) + .7f); if (dt > 0 && w.fx.shake > .01f) c += Random.insideUnitSphere * w.fx.shake * .5f;
            w.cam.transform.SetPositionAndRotation(c, Quaternion.Euler(-pitch, yaw, bank * 3.4f * flyK)); fov = Mathf.Lerp(fov, 72 + Step(40, 350, sp) * 24 + boostK * (g ? 0 : 4), Ex(5, dt)); w.cam.fieldOfView = fov;
        }
    }
}
