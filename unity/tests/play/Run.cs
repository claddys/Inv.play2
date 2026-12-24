// Plays the real game code without Unity:  dotnet run -c Release --project unity/tests/play [folder for picture dumps [names]]
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using Skybreaker;
using UnityEngine;

static class Run
{
    static bool Grounded => typeof(Hero).GetField("mode", BindingFlags.NonPublic | BindingFlags.Instance).GetValue(w.hero).ToString() == "Ground";
    static World w; static MethodInfo update, gui; static int bad; static string dump; static string[] only; static double worst, total; static int frames;
    static void Check(bool ok, string s) { Console.WriteLine((ok ? "  ok   " : "  FAIL ") + s); if (!ok) bad++; }
    static void Step(int n = 1, Action each = null)
    {
        for (int i = 0; i < n; i++)
        {
            Time.time += Time.deltaTime; Graphics.count = Graphics.instances = 0; Graphics.calls.Clear(); GUI.texts.Clear(); var s = Stopwatch.StartNew(); update.Invoke(w, null); double ms = s.Elapsed.TotalMilliseconds; if (frames++ > 60) { worst = Math.Max(worst, ms); total += ms; } gui.Invoke(w, null);
            Input.pressed.Clear(); Input.mouse.Clear(); Input.mx = Input.my = 0; var p = w.hero.pos; if (float.IsNaN(p.x + p.y + p.z + w.hero.vel.x)) throw new Exception("position is not a number"); each?.Invoke();
        }
    }
    static void Hold(params KeyCode[] k) { Input.down.Clear(); foreach (var x in k) Input.down.Add(x); }
    static void Tap(KeyCode k) => Input.pressed.Add(k);
    static void Put(float x, float y, float z, float yaw) { Hold(); w.hero.Drop(); w.hero.Teleport(new Vector3(x, y, z), yaw); typeof(Hero).GetField("pitch", BindingFlags.NonPublic | BindingFlags.Instance).SetValue(w.hero, 0f); Step(2); }
    static void Main(string[] a) { try { Go(a); } catch (Exception e) { Console.WriteLine(e); bad++; } Console.WriteLine(bad == 0 ? "ALL PASSED" : bad + " FAILED"); Environment.Exit(bad); }
    static void Go(string[] a)
    {
        dump = a.Length > 0 ? a[0] : null; only = a.Skip(1).ToArray(); var d = AppContext.BaseDirectory; while (!Directory.Exists(Path.Combine(d, "Skybreaker"))) d = Path.GetDirectoryName(d); Resources.Root = Path.Combine(d, "Skybreaker/Assets/Skybreaker/Resources");
        var t = Stopwatch.StartNew(); typeof(World).GetMethod("Boot", BindingFlags.NonPublic | BindingFlags.Static).Invoke(null, null); w = UnityEngine.Object.FindObjectsOfType<World>()[0]; update = typeof(World).GetMethod("Update", BindingFlags.NonPublic | BindingFlags.Instance); gui = typeof(World).GetMethod("OnGUI", BindingFlags.NonPublic | BindingFlags.Instance);
        long tris = w.view.city.buildings.Count; Console.WriteLine($"start {t.ElapsedMilliseconds} ms, {GameObject.All.Count} objects, {GameObject.All.Select(g => g.GetComponent<MeshFilter>()).Where(m => m?.sharedMesh != null).Sum(m => m.sharedMesh.T.Sum(x => (long)x.Length / 3)):N0} triangles in the scene");
        Step(30); Shot("spawn"); Console.WriteLine($"draw calls for small things {Graphics.count}, copies {Graphics.instances}");
        // a long straight road (700, -460), running north to south
        for (int h = 0; h < 6; h++)
        {
            string n = HeroInfo.All[h].name; Tap(KeyCode.Alpha1 + h); Step(1); bool fly = h != 5; Put(700, 2.2f, -460, 0); Hold(KeyCode.C); Step(60); Hold(); Step(40); float stand = w.hero.pos.y; Check(w.hero.Altitude < .1f, $"{n} stands on the street (feet {w.hero.Altitude:0.00} m)"); Shot("stand" + h, 4.6f);
            Hold(KeyCode.W); Step(90); float run = w.hero.vel.magnitude; Shot("run" + h, 4.6f); Hold(KeyCode.W, KeyCode.LeftShift); Step(90); float sprint = w.hero.vel.magnitude; Hold(); Step(60); Check(w.hero.vel.magnitude < .5f && sprint > run + 5, $"{n} runs {run:0} m/s, sprints {sprint:0} m/s, stops");
            if (fly)
            {
                Hold(KeyCode.Space); Step(150); Check(w.hero.Altitude > 60, $"{n} takes off, {w.hero.Altitude:0} m"); Hold(); Step(90); Shot("hover" + h, 4.6f); Hold(KeyCode.W); Step(80); float c = w.hero.vel.magnitude; Hold(KeyCode.W, KeyCode.LeftShift); Step(200); float b = w.hero.vel.magnitude; Shot("boost" + h, 4.6f); Check(c > 40 && b > 220, $"{n} cruises {c:0}, boosts {b:0} m/s"); Hold(); Step(200); Check(w.hero.vel.magnitude < 2, $"{n} stops in the air");
                Put(700, 90, -300, 0); int c0 = w.city.destroyed; Tap(KeyCode.F); Step(20); int guard = 0; while (w.hero.Altitude > .3f && guard++ < 200) Step(); Step(8); Shot("slam" + h, 9); Step(70); Check(w.hero.Altitude < .3f, $"{n} slams into the ground");
            }
            else
            {
                Hold(KeyCode.Space); Step(60); Check(w.hero.Altitude < .5f, n + " stays down while charging"); Hold(); float top = 0; Step(1); Hold(KeyCode.W); Step(80, () => top = Math.Max(top, w.hero.Altitude)); Shot("leap" + h, 4.6f); Step(500, () => top = Math.Max(top, w.hero.Altitude)); Check(top > 150 && top < 260 && Grounded, $"{n} leaps {top:0} m and lands (now {w.hero.Altitude:0.0} m up on whatever is below)"); Hold(KeyCode.Space, KeyCode.LeftShift); Step(400); Hold(KeyCode.LeftShift); Step(600); { int g = 0; while (!Grounded && g++ < 600) Step(); bool swims = w.city.IsWater(w.hero.pos.x, w.hero.pos.z) && w.hero.pos.y < 3; Check(Grounded || swims, $"{n} always comes down" + (swims ? " (here into the bay)" : "")); }
            }
        }
        // cars are solid
        { Tap(KeyCode.Alpha1); Step(1); var c = w.props.First(p => p.kind == Prop.Kind.Car && p.state == Prop.State.Rest && Math.Abs(p.Pos.x) < 600 && Math.Abs((p.t.rotation * Vector3.forward).z) > .9f); Vector3 at = c.Pos; Put(at.x, 1.1f, at.z - 14, 0); Tap(KeyCode.X); Step(20); Hold(KeyCode.W); Step(420); Check(c.state == Prop.State.Rest && w.hero.pos.z < at.z - 1, "walking into a car stops you"); Tap(KeyCode.X); Put(at.x, 1.1f, at.z - 45, 0); Step(20); Hold(KeyCode.W, KeyCode.LeftShift); Step(130); Check(c.touched, "sprinting into it knocks it away"); Hold(); Step(60); }
        // buildings
        Tap(KeyCode.Alpha1 + 1); Step(1); var tower = w.city.buildings.OrderByDescending(b => b.h).First(); float bx = w.city.WX(tower.x0) + (tower.w - 1) * 2.5f, bz = w.city.WX(tower.z0) - 2.5f; int g0;
        Put(bx, 40, bz - 1.9f, 0); g0 = w.city.destroyed; var hint = w.hero.Hint(); for (int i = 0; i < 4; i++) { Input.mouse.Add(0); Step(1); Input.mouse.Add(0); Step(22); } Step(30); Shot("punch"); Check(w.city.destroyed > g0 + 10, $"a punch combo breaks {w.city.destroyed - g0} cells");
        Put(bx, 100, bz - 1.9f, 0); hint = w.hero.Hint(); Tap(KeyCode.E); Step(70); var held = w.props.FirstOrDefault(p => p.state == Prop.State.Held); Check(held != null && held.kind == Prop.Kind.Piece, $"tears a piece out of the wall ({hint} -> {held?.label})"); Shot("carry"); if (held != null) { Hold(KeyCode.S); Step(60); Hold(); Step(20); g0 = w.city.destroyed; Tap(KeyCode.E); Step(100); Check(held.state != Prop.State.Held && w.city.destroyed > g0, $"thrown back it breaks {w.city.destroyed - g0} cells"); }
        var car = w.props.First(p => p.kind == Prop.Kind.Car && p.state == Prop.State.Rest && Math.Abs(p.Pos.x) < 600); Put(car.Pos.x, 2, car.Pos.z - 3.4f, 0); hint = w.hero.Hint(); Tap(KeyCode.E); Step(60); held = w.props.FirstOrDefault(p => p.state == Prop.State.Held); Check(held != null && held.kind == Prop.Kind.Car, $"picks up a car ({hint})"); Shot("car"); Tap(KeyCode.E); Step(25); Check(held != null && held.state == Prop.State.Fly && held.vel.magnitude > 60, "throws it"); Step(200);
        Put(700, 1.1f, -200, 0); Step(30); foreach (var p in w.props) if ((p.Pos - w.hero.pos).magnitude < 25) p.Pos += Vector3.right * 60; hint = w.hero.Hint(); Tap(KeyCode.E); Step(60); held = w.props.FirstOrDefault(p => p.state == Prop.State.Held); Check(held != null && held.kind == Prop.Kind.Slab, $"tears up the street ({hint})"); Shot("slab"); Tap(KeyCode.E); Step(120);
        // bring the tower down: cut through one side at the bottom
        var low = w.city.buildings.Where(b => !b.down && b.h > 30 && b.w >= 6 && b.w <= 10).OrderByDescending(b => b.h).First(); float lx = w.city.WX(low.x0), lz = w.city.WX(low.z0) + (low.d - 1) * 2.5f; Console.WriteLine($"  tower {low.w} x {low.d}, {low.h} floors"); for (int z = 0; z < low.d; z++) for (int x = 0; x < low.w * 2 / 3; x++) w.city.DestroySphere(new F3(lx + x * 5, 12, w.city.WX(low.z0) + z * 5), 3); Put(lx - 40, 330, lz - 210, 8); typeof(Hero).GetField("pitch", BindingFlags.NonPublic | BindingFlags.Instance).SetValue(w.hero, -45f); Step(150); Shot("topple"); int peak = w.falling.Count;  Step(100); Shot("collapse"); Step(150); Shot("collapse2"); int more = 0; while (w.falling.Count > 0 && more++ < 1500) Step(); Check(more < 900 && peak > 0 && low.alive < (low.end - low.start) / 3 && w.falling.Count == 0, $"a {low.h}-floor tower topples and settles ({peak} falling sections, all still after {(400 + more) / 60} s, {low.alive} of {low.end - low.start} cells left)"); Shot("after");
        // a wild minute at full speed through downtown
        var rng = new System.Random(4); Put(0, 60, 0, 0); Hold(KeyCode.W, KeyCode.LeftShift); worst = total = 0; int f0 = frames; for (int i = 0; i < 3600; i++) { if (i % 40 == 0) { Input.mx = rng.Next(-40, 40); Input.my = w.hero.pos.y > 150 ? -12 : w.hero.pos.y < 25 ? 9 : rng.Next(-5, 5); } if (i % 200 == 100) Input.mouse.Add(1); if (i % 300 == 200) Input.mouse.Add(0); if (Math.Abs(w.hero.pos.x) > 600 || Math.Abs(w.hero.pos.z) > 600) w.hero.Teleport(new Vector3(0, 60, 0), i); Step(); }
        Console.WriteLine($"rampage: {w.city.destroyed} cells, score {w.score}, game code {total / (frames - f0):0.00} ms per frame, worst {worst:0.0} ms, {GameObject.All.Count} objects"); Shot("rampage");
        Hold(); Tap(KeyCode.R); Step(1); Check(w.city.destroyed == 0 && w.props.All(p => p.kind == Prop.Kind.Car), "R rebuilds the city"); Tap(KeyCode.Escape); Step(5); Check(w.menu && GUI.texts.Contains("Paused"), "Esc pauses"); Tap(KeyCode.Escape); Step(5); Check(!w.menu, "Esc again continues"); Console.WriteLine("sounds played: " + string.Join(" ", AudioSource.played.Select(k => k.Key + ":" + k.Value)));
    }

    /* ---------- write what would be on screen, for tools/view.js ---------- */
    static void Shot(string name, float side = 0)
    {
        if (dump == null || (only.Length > 0 && !only.Contains(name))) return; Directory.CreateDirectory(dump); Graphics.keep = true; float dt = Time.deltaTime; Time.deltaTime = 1e-5f; Step(); Time.deltaTime = dt; Graphics.keep = false; var cam = w.cam.transform; if (side > 0) { var a = Quaternion.Euler(0, 125, 0) * (w.cam.transform.rotation * Vector3.forward); a.y = .12f; a = a.normalized; cam.SetPositionAndRotation(w.hero.pos + a * side, Quaternion.LookRotation(-a, Vector3.up)); w.cam.fieldOfView = 50; }
        using var f = new BinaryWriter(File.Create(Path.Combine(dump, name + ".bin"))); var ids = new Dictionary<(Mesh, int), int>(); var items = new List<(Mesh m, int sub, Material mat, Matrix4x4[] mx, Vector4[] tint, Vector4[] tile, Vector3[] v, Vector3[] n)>(); var cp = w.cam.transform.position;
        foreach (var g in GameObject.All)
        {
            bool on = true; for (var q = g.transform; q != null; q = q.parent) on &= q.gameObject.activeSelf; if (!on) continue; var r = g.GetComponent<MeshRenderer>(); var mf = g.GetComponent<MeshFilter>();
            if (r != null && r.enabled && mf?.sharedMesh != null) for (int s = 0; s < mf.sharedMesh.T.Count; s++) { Vector4[] ti = null; r.block?.a.TryGetValue(Art.Tint, out ti); items.Add((mf.sharedMesh, s, r.sharedMaterials[Math.Min(s, r.sharedMaterials.Length - 1)], new[] { g.transform.localToWorldMatrix }, ti, null, null, null)); }
            var k = g.GetComponent<SkinnedMeshRenderer>(); if (k == null) continue; var m = k.sharedMesh; var bm = k.bones.Select((b, i) => b.localToWorldMatrix * m.bindposes[i]).ToArray(); var V = new Vector3[m.V.Length]; var N = new Vector3[V.Length];
            for (int i = 0; i < V.Length; i++) { var b = m.boneWeights[i]; void Add(int j, float q) { if (q > 0) { V[i] += bm[j].MultiplyPoint3x4(m.V[i]) * q; N[i] += bm[j].MultiplyVector(m.N[i]) * q; } } Add(b.boneIndex0, b.weight0); Add(b.boneIndex1, b.weight1); Add(b.boneIndex2, b.weight2); Add(b.boneIndex3, b.weight3); } items.Add((m, 0, k.sharedMaterial, new[] { Matrix4x4.identity }, null, null, V, N));
        }
        foreach (var c in Graphics.calls) { c.props.TryGetValue(Art.Tint, out var ti); c.props.TryGetValue(Art.Tile, out var tl); items.Add((c.mesh, c.sub, c.mat, c.m, ti, tl, null, null)); }
        var q0 = w.cam.transform.rotation; foreach (float v in new[] { cp.x, cp.y, cp.z, q0.x, q0.y, q0.z, q0.w, w.cam.fieldOfView }) f.Write(v);
        var parts = GameObject.All.Select(g => g.GetComponent<ParticleSystem>()).Where(p => p != null).SelectMany(p => p.live.Where(e => e.born + e.startLifetime > Time.time).Select(e => (p.gameObject.name, e))).ToList(); f.Write(parts.Count); foreach (var (nm, e) in parts) { float age = Time.time - e.born; var p = e.position + e.velocity * (1 - MathF.Exp(-2 * age)) * .5f; float k = age / e.startLifetime; foreach (float v in new[] { p.x, p.y, p.z, e.startSize * (nm == "Dust" ? .4f + .6f * k : 1 - .6f * k), e.startColor.r, e.startColor.g, e.startColor.b, e.startColor.a * (1 - k), nm == "Dust" ? 0 : 1 }) f.Write(v); }
        f.Write(items.Count); foreach (var it in items)
        {
            object T(string n) => it.mat.v.TryGetValue(n, out var o) ? o : null; f.Write((T("_MainTex") as Texture)?.name ?? (T("_Waves") as Texture)?.name ?? ""); f.Write(it.mat.shader.name); f.Write((T("_Glow") as Texture)?.name ?? ""); var c = T("_Color") is Color cc ? cc : Color.white; f.Write(c.r); f.Write(c.g); f.Write(c.b); f.Write(c.a); f.Write(T("_Cutoff") is float cf ? cf : -1f); f.Write(T("_Cull") is float cu ? (int)cu : 2);
            int id = -1; bool own = it.v != null; if (!own && ids.TryGetValue((it.m, 0), out id)) f.Write(id); else { f.Write(-1); if (!own) ids[(it.m, 0)] = ids.Count; else ids[(it.m, 99)] = ids.Count; var V = it.v ?? it.m.V; var N = it.n ?? it.m.N; f.Write(V.Length); for (int i = 0; i < V.Length; i++) { f.Write(V[i].x); f.Write(V[i].y); f.Write(V[i].z); var nn = i < N.Length ? N[i] : Vector3.up; f.Write(nn.x); f.Write(nn.y); f.Write(nn.z); f.Write(it.m.U.Length > i ? it.m.U[i].x : 0); f.Write(it.m.U.Length > i ? it.m.U[i].y : 0); var k = it.m.K.Length > i ? it.m.K[i] : Color.white; f.Write(k.r); f.Write(k.g); f.Write(k.b); f.Write(k.a); } }
            var tr = it.m.T[it.sub]; f.Write(tr.Length); foreach (int i in tr) f.Write(i); f.Write(it.mx.Length); for (int i = 0; i < it.mx.Length; i++) { var m = it.mx[i]; foreach (float v in new[] { m.m00, m.m10, m.m20, m.m01, m.m11, m.m21, m.m02, m.m12, m.m22, m.m03, m.m13, m.m23 }) f.Write(v); var ti = it.tint == null ? new Vector4(1, 1, 1, 1) : it.tint[Math.Min(i, it.tint.Length - 1)]; f.Write(ti.x); f.Write(ti.y); f.Write(ti.z); var tl = it.tile == null ? new Vector4(1, 1, 0, 0) : it.tile[i]; f.Write(tl.x); f.Write(tl.y); f.Write(tl.z); f.Write(tl.w); }
        }
    }
}
