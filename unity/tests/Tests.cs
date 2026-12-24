// Runs the engine-free part of the game (city, collapse, data files) without Unity:  dotnet run --project unity/tests
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using Skybreaker;

static class Tests
{
    static int bad;
    static void Check(bool ok, string what) { Console.WriteLine((ok ? "  ok   " : "  FAIL ") + what); if (!ok) bad++; }
    static string Data(string n) { var d = AppContext.BaseDirectory; while (!Directory.Exists(Path.Combine(d, "Skybreaker"))) d = Path.GetDirectoryName(d); return Path.Combine(d, "Skybreaker/Assets/Skybreaker/Resources/Data", n + ".bytes"); }

    static int Main()
    {
        var c = City.Read(File.ReadAllBytes(Data("city")));
        Console.WriteLine($"city: {c.buildings.Count} buildings, {c.CellCount} cells");
        Check(c.CellCount > 100000 && c.grid.Count(v => v > 0) == c.CellCount, "every cell has its own place in the grid");
        Check(Enumerable.Range(0, c.CellCount).All(i => c.CellAt(c.Centre(i)) == i), "looking a cell up by position finds it");
        var F = new List<Section>(); c.Solve(int.MaxValue, F); Check(F.Count == 0 && c.destroyed == 0, "nothing falls in an untouched city");
        Check(c.SurfaceAt(-c.spawn.x * 0 + 700, -460) == "road", "road where the browser version has one (mirrored)");
        Check(c.Raycast(new F3(c.spawn.x, 600, c.spawn.z), new F3(0, 1, 0), 500) < 0, "a ray into the sky hits nothing");

        // knock one side out of the tallest tower
        var t = c.buildings.OrderByDescending(b => b.h).First(); float cx = c.WX(t.x0) + (t.w - 1) * c.CW / 2, cz = c.WX(t.z0) + (t.d - 1) * c.CW / 2;
        float hit = c.Raycast(new F3(cx - 400, c.GY * c.CH + 5, cz), new F3(1, 0, 0), 800); Check(hit < 0, "a ray above the roofs passes");
        hit = c.Raycast(new F3(cx, c.GY * c.CH + 5, cz), new F3(0, -1, 0), 400); Check(Math.Abs(c.GY * c.CH + 5 - hit - c.Support(cx, cz, c.GY * c.CH, c.GY, out _)) < .01f, "ray and standing height agree on the roof");
        Console.WriteLine($"tower: {t.w}x{t.d}x{t.h}, {t.alive} cells");
        for (int z = 0; z < t.d; z++) for (int x = 0; x < (t.w + 1) / 2; x++) for (int y = 3; y < 5; y++) { int i = c.At(t.x0 + x, y, t.z0 + z); if (i >= 0) c.Kill(i, true); }
        int before = c.CellCount - c.destroyed; c.Solve(int.MaxValue, F);
        Check(F.Any(s => s.leans && s.cells.Length > 100), "the tower tips over the missing side"); var big = F.OrderByDescending(s => s.cells.Length).First();
        Check(big.dir.x < -.9f, $"it leans towards the hole (direction {big.dir.x:0.00})"); Check(t.down, "it counts as brought down");
        Check(before - F.Sum(s => s.cells.Length) == c.CellCount - c.destroyed, $"no cell is lost or doubled ({F.Count} sections, {big.cells.Length} cells in the largest)");
        Check(Enumerable.Range(0, c.CellCount).All(i => c.alive[i] == (c.At(c.cx[i], c.cy[i], c.cz[i]) == i)), "grid and cells still agree");

        // fly through the whole city and keep solving
        var rng = new Random(1); double worst = 0, solve = 0; var w = new Stopwatch(); F.Clear();
        for (int f = 0; f < 3000; f++) { float a = f * .013f, r = 60 + f * .22f; w.Restart(); c.DestroySphere(new F3(MathF.Cos(a) * r, 6 + rng.Next(60), MathF.Sin(a) * r), 3.4f); double d = w.Elapsed.TotalMilliseconds; w.Restart(); c.Solve(4, F); solve = Math.Max(solve, w.Elapsed.TotalMilliseconds); worst = Math.Max(worst, d); }
        c.Solve(int.MaxValue, F); int left = Enumerable.Range(0, c.CellCount).Count(i => c.alive[i]);
        Console.WriteLine($"rampage: {c.destroyed} cells gone, {F.Count} sections, worst punch {worst:0.0} ms, worst collapse check {solve:0.0} ms");
        // every remaining cell must be connected to the ground through its own building
        var seen = new bool[c.CellCount]; var st = new Stack<int>(); for (int i = 0; i < c.CellCount; i++) if (c.alive[i] && c.cy[i] == 0) { seen[i] = true; st.Push(i); }
        while (st.Count > 0) { int i = st.Pop(); foreach (var (x, y, z) in new[] { (1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1) }) { int j = c.At(c.cx[i] + x, c.cy[i] + y, c.cz[i] + z); if (j >= 0 && !seen[j] && c.owner[j] == c.owner[i]) { seen[j] = true; st.Push(j); } } }
        int floating = Enumerable.Range(0, c.CellCount).Count(i => c.alive[i] && !seen[i]); Check(floating == 0, $"nothing is left floating in the air ({floating} of {left})");
        int wall = Enumerable.Range(0, c.CellCount).First(i => c.alive[i] && c.cy[i] == 1); var torn = c.Tear(wall, c.Centre(wall) - new F3(6, 0, 0), 3); Check(torn != null && torn.cells.Length >= 1 && !c.alive[wall], "a piece can be torn out of a wall");
        c.Rebuild(); F.Clear(); c.Solve(int.MaxValue, F); Check(c.alive.All(v => v) && F.Count == 0 && c.grid.Count(v => v > 0) == c.CellCount, "rebuilding restores the city");

        var s = SceneryData.Read(File.ReadAllBytes(Data("scenery")));
        Console.WriteLine($"scenery: {s.ground.Count} ground meshes, {s.sets.Sum(q => q.items.Length)} objects of {s.sets.Count} kinds, {s.cars.Length} cars of {s.carTypes.Count} types");
        Check(s.ground.Concat(s.sets.Select(q => q.mesh)).Concat(s.carTypes.Select(q => q.mesh)).All(Sound), "all scenery meshes are sound");
        foreach (var id in new[] { "vanguard", "warden", "prism", "torrak", "malgrim", "grimhorn" })
        {
            var h = HeroData.Read(File.ReadAllBytes(Data("hero_" + id)));
            bool unit = h.clips.Values.All(k => { for (int f = 0; f < k.frames; f++) for (int j = 0; j < h.joints.Length; j++) { int o = f * k.stride + 3 + j * 4; float l = 0; for (int q = 0; q < 4; q++) l += k.data[o + q] * k.data[o + q]; if (Math.Abs(l - 1) > .01f) return false; } return true; });
            string worstN = ""; float jump = 0; foreach (var k in h.clips.Values) for (int f = 0; f < (k.loop ? k.frames : k.frames - 1); f++) for (int j = 0; j < h.joints.Length; j++) { int a = f * k.stride + 3 + j * 4, b = (f + 1) % k.frames * k.stride + 3 + j * 4; float d = 0; for (int q = 0; q < 4; q++) d += k.data[a + q] * k.data[b + q]; float ang = 2 * MathF.Acos(Math.Min(1, Math.Abs(d))) * 57.3f; if (ang > jump && k.loop) { jump = ang; worstN = k.name + " frame " + f + " " + h.joints[j]; } }
            Check(Sound(h.body) && h.parts.All(p => Sound(p.mesh)) && unit && h.clips.Count >= 20, $"{id}: {h.body.tris.Length / 3} triangles, {h.bones.Length} bones, {h.clips.Count} clips, largest step in a loop {jump:0} deg ({worstN})");
        }
        Console.WriteLine(bad == 0 ? "ALL PASSED" : bad + " FAILED"); return bad;
    }
    static bool Sound(MeshData m) => m.tris.Length % 3 == 0 && m.tris.All(i => i >= 0 && i < m.pos.Length) && m.pos.All(p => !float.IsNaN(p.x + p.y + p.z)) && Facing(m) > .6f;
    // share of triangles whose winding (clockwise = front in Unity) matches the normals
    static float Facing(MeshData m) { int ok = 0, n = 0; for (int i = 0; i < m.tris.Length; i += 3) { F3 a = m.pos[m.tris[i]], b = m.pos[m.tris[i + 1]] - a, c = m.pos[m.tris[i + 2]] - a, q = m.nrm[m.tris[i]]; var x = new F3(b.y * c.z - b.z * c.y, b.z * c.x - b.x * c.z, b.x * c.y - b.y * c.x); if (x.Length < 1e-9f) continue; n++; if (x.x * q.x + x.y * q.y + x.z * q.z > 0) ok++; } return n == 0 ? 1 : ok / (float)n; }
}
