using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Skybreaker
{
    /// <summary>Starts by itself when you press Play, loads the city and heroes and runs the frame.</summary>
    public sealed class World : MonoBehaviour
    {
        public City city; public CityView view; public Scenery scenery; public Falling falling; public Fx fx; public Sound sound; public Hero hero;
        public readonly List<Prop> props = new List<Prop>(); public Vector3 push; public Camera cam; public int score; public string note = ""; public float noteT;
        public bool help = true, menu; SceneryData data; readonly List<Section> sections = new List<Section>(); Transform carRoot; Light sun; string error;
        public Vector3 CameraPos => cam != null ? cam.transform.position : Vector3.zero;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void Boot() { new GameObject("Skybreaker").AddComponent<World>(); }

        void Awake()
        {
            try { Load(); } catch (System.Exception e) { error = e.Message; Debug.LogException(e); enabled = false; }
        }
        void Load()
        {
            Art.Clear(); Application.targetFrameRate = -1; Cursor.lockState = CursorLockMode.Locked; Cursor.visible = false;
            foreach (var c in Camera.allCameras) c.gameObject.SetActive(false);
            var cg = new GameObject("Hero camera"); cg.transform.SetParent(transform, false); cam = cg.AddComponent<Camera>(); cg.AddComponent<AudioListener>(); cam.nearClipPlane = .3f; cam.farClipPlane = 6000; cam.fieldOfView = 72; cg.tag = "MainCamera";
            foreach (var l in FindObjectsOfType<Light>()) if (l.type == LightType.Directional) sun = l;
            if (sun == null) { sun = new GameObject("Sun").AddComponent<Light>(); sun.type = LightType.Directional; }
            sun.transform.rotation = Quaternion.Euler(46, 38, 0); sun.color = new Color(1, .955f, .88f); sun.intensity = 1.05f; sun.shadows = LightShadows.Soft; sun.shadowStrength = .85f; RenderSettings.sun = sun;
            RenderSettings.ambientMode = AmbientMode.Trilight; RenderSettings.ambientSkyColor = new Color(.58f, .67f, .8f); RenderSettings.ambientEquatorColor = new Color(.5f, .52f, .56f); RenderSettings.ambientGroundColor = new Color(.33f, .31f, .29f);
            RenderSettings.fog = true; RenderSettings.fogMode = FogMode.Linear; RenderSettings.fogColor = new Color(.72f, .81f, .9f); RenderSettings.fogStartDistance = 500; RenderSettings.fogEndDistance = 3600;
            if (RenderSettings.skybox == null) { cam.clearFlags = CameraClearFlags.SolidColor; cam.backgroundColor = new Color(.52f, .69f, .88f); }
            QualitySettings.shadowDistance = 260; QualitySettings.shadowCascades = 4;

            city = City.Read(Art.Data("city")); data = SceneryData.Read(Art.Data("scenery"));
            view = new CityView(city, transform); fx = new Fx(this, transform); sound = new Sound(cg.transform); scenery = new Scenery(this, data, transform); falling = new Falling(this);
            view.Refresh(int.MaxValue); PlaceCars(); hero = new Hero(this); hero.Choose(0); hero.Teleport(Art.V(city.spawn), 180);
        }
        void PlaceCars()
        {
            if (carRoot != null) Destroy(carRoot.gameObject); carRoot = new GameObject("Cars").transform; carRoot.SetParent(transform, false); props.Clear();
            carMeshes = carMeshes ?? data.carTypes.ConvertAll(t => Art.MakeMesh(t.mesh)).ToArray(); var mat = Art.Lit("", null, .35f, .25f); var b = new MaterialPropertyBlock();
            foreach (var c in data.cars)
            {
                var t = data.carTypes[c.type]; var g = Art.Object(t.mesh.name, carMeshes[c.type], mat, carRoot); g.transform.position = Art.V(c.at.pos); g.transform.rotation = Art.Q(c.at);
                b.SetVector(Art.Tint, Art.C4(c.at.tint)); g.GetComponent<MeshRenderer>().SetPropertyBlock(b); props.Add(new Prop(this, Prop.Kind.Car, g, t.radius, t.halfHeight, t.mass, t.mesh.name));
            }
        }
        Mesh[] carMeshes;

        /// <summary>Rips a block of cells out of a wall and hands it over as something to carry.</summary>
        public Prop TearPiece(int cell, Vector3 from, int size)
        {
            var s = city.Tear(cell, Art.F(from), size); if (s == null) return null; var m = view.SectionMesh(s, out Vector3 half); var g = Art.Object("piece", m, view.side, transform); g.GetComponent<MeshRenderer>().sharedMaterials = view.Materials; g.transform.position = Art.V(s.centre);
            for (int i = 0; i < 12; i++) fx.Puff(g.transform.position, 1.2f); sound.Crunch(g.transform.position, 1); sound.Boom(g.transform.position, .3f); fx.Shake(g.transform.position, .5f);
            var p = new Prop(this, Prop.Kind.Piece, g, Mathf.Max(half.x, half.z), half.y, Mathf.Max(2, s.cells.Length * .9f), "piece of a building"); props.Add(p); return p;
        }
        public Prop TearGround(Vector3 at, float size)
        {
            string k = city.SurfaceAt(at.x, at.z); if (k == "water") return null; Color c = k == "grass" ? new Color(.12f, .25f, .05f) : k == "sand" ? new Color(.7f, .56f, .31f) : k == "road" || k == "lot" ? new Color(.045f, .046f, .05f) : new Color(.49f, .46f, .39f);
            var g = Art.Object("slab", Slab(size, c), Art.Lit("concrete", null, .95f), transform); at.y = city.GroundHeight(at.x, at.z); g.transform.position = at; fx.Crater(at.x, at.z, size * .75f); for (int i = 0; i < 10; i++) fx.Puff(at, 1.2f); sound.Crunch(at, 1); fx.Shake(at, .4f);
            var p = new Prop(this, Prop.Kind.Slab, g, size * .6f, size * .22f, size * 1.6f, "slab of ground"); props.Add(p); return p;
        }
        static Mesh Slab(float s, Color top)
        {
            const int N = 9; var v = new List<Vector3>(); var c = new List<Color>(); var t = new List<int>(); var r = new float[N]; for (int i = 0; i < N; i++) r[i] = s * Random.Range(.5f, .68f); Color dirt = new Color(.14f, .09f, .055f);
            for (int i = 0; i < N; i++)
            {
                int j = (i + 1) % N; Vector3 P(int q, float y, float k) => new Vector3(Mathf.Cos(q * 6.2832f / N) * r[q] * k, y, Mathf.Sin(q * 6.2832f / N) * r[q] * k); float h = s * .2f;
                void Tri(Vector3 a, Vector3 b, Vector3 d, Color k) { int o = v.Count; v.Add(a); v.Add(b); v.Add(d); for (int q = 0; q < 3; q++) c.Add(k); t.Add(o); t.Add(o + 1); t.Add(o + 2); }
                Tri(new Vector3(0, h, 0), P(j, h, 1), P(i, h, 1), top); Tri(P(i, h, 1), P(j, h, 1), P(j, -h, .7f), dirt); Tri(P(i, h, 1), P(j, -h, .7f), P(i, -h, .7f), dirt); Tri(new Vector3(0, -h * 1.5f, 0), P(i, -h, .7f), P(j, -h, .7f), dirt);
            }
            var m = new Mesh { name = "slab" }; m.SetVertices(v); m.SetUVs(0, v.ConvertAll(p => new Vector2(p.x, p.z) * .4f)); m.SetColors(c); m.SetTriangles(t, 0); m.RecalculateNormals(); m.RecalculateBounds(); return m;
        }

        /// <summary>Pushes loose things away from a point.</summary>
        public void Impulse(Vector3 p, float R, float power, Prop skip)
        {
            for (int i = 0; i < props.Count; i++)
            {
                var o = props[i]; if (o == skip || o.state == Prop.State.Held) continue; Vector3 d = o.Pos - p; float l = d.magnitude; if (l > R + o.radius) continue;
                float k = power * (1 - .6f * l / (R + o.radius)) / Mathf.Sqrt(Mathf.Max(1, o.mass * .4f)); if (k < 2) continue; Vector3 v = d.normalized * k; v.y = Mathf.Abs(v.y) + k * .5f; o.Launch(v + (o.state == Prop.State.Fly ? o.vel * .5f : Vector3.zero), Random.insideUnitSphere * Mathf.Min(6, k * .3f));
            }
        }
        public void HitProps(Prop a, float speed)
        {
            foreach (var o in props) { if (o == a || o.state == Prop.State.Held) continue; float r = a.radius + o.radius; Vector3 d = o.Pos - a.Pos; if (Mathf.Abs(d.x) > r || Mathf.Abs(d.z) > r || d.sqrMagnitude > r * r * .7f) continue; if (o.state == Prop.State.Fly && o.age < .4f) continue; float k = a.mass / (a.mass + o.mass); o.Launch(a.vel * k * 1.1f + Vector3.up * speed * .2f, Random.insideUnitSphere * 5); a.vel *= 1 - .5f * (1 - k); sound.Crunch(o.Pos, .8f); if (speed > 45) { o.Burn(); break; } }
        }
        public Prop NearestProp(Vector3 p, Vector3 dir, float reach)
        {
            Prop best = null; float bs = -1e9f; foreach (var o in props) { if (o.state == Prop.State.Held || !o.t.gameObject.activeSelf) continue; Vector3 d = o.Pos - p; float l = d.magnitude; if (l > reach + o.radius) continue; float s = Vector3.Dot(d / Mathf.Max(.1f, l), dir) * 2 - l / reach; if (s > bs && (Vector3.Dot(d, dir) > 0 || l < o.radius + 2)) { bs = s; best = o; } } return best;
        }
        public void Score(int n) { score += n; }
        public void Announce(string s) { note = s; noteT = 2.2f; }
        public void Rebuild()
        {
            hero.Drop(); foreach (var p in props) if (p.kind != Prop.Kind.Car) { Destroy(p.t.GetComponent<MeshFilter>().sharedMesh); Destroy(p.t.gameObject); }
            falling.Clear(); fx.ClearAll(); city.Rebuild(); view.Refresh(int.MaxValue); scenery.Reset(); PlaceCars(); score = 0; Announce("City rebuilt");
        }

        void Update()
        {
            float dt = Mathf.Min(Time.deltaTime, .05f);
            if (Input.GetKeyDown(KeyCode.Escape)) { menu = !menu; Cursor.lockState = menu ? CursorLockMode.None : CursorLockMode.Locked; Cursor.visible = menu; Time.timeScale = menu ? 0 : 1; }
            if (Input.GetKeyDown(KeyCode.H)) help = !help;
            if (menu) { hero.Look(0); scenery.Draw(cam); falling.Update(0); fx.Update(0); return; }
            if (Input.GetKeyDown(KeyCode.R)) Rebuild();
            for (int i = 0; i < HeroInfo.All.Length; i++) if (Input.GetKeyDown(KeyCode.Alpha1 + i)) hero.Choose(i);
            push = hero.vel; hero.Update(dt); fx.Broken(city, push); push = Vector3.zero;
            for (int i = 0; i < props.Count; i++) props[i].Update(dt);
            sections.Clear(); city.Solve(3, sections); foreach (var s in sections) falling.Add(s);
            falling.Update(dt); fx.Broken(city, push); scenery.CellsRemoved(city.removed); city.removed.Clear();
            view.Refresh(10); hero.Look(dt); scenery.Draw(cam); fx.Update(dt); sound.Wind(hero.vel.magnitude, dt); if (noteT > 0) noteT -= dt;
        }
        void OnDestroy() { Time.timeScale = 1; Cursor.lockState = CursorLockMode.None; Cursor.visible = true; }

        GUIStyle big, small, mid; Texture2D dot;
        void OnGUI()
        {
            float k = Screen.height / 720f; GUI.matrix = Matrix4x4.Scale(new Vector3(k, k, 1)); float W = Screen.width / k, H = 720;
            if (big == null) { big = new GUIStyle(GUI.skin.label) { fontSize = 30, fontStyle = FontStyle.Bold }; mid = new GUIStyle(GUI.skin.label) { fontSize = 17 }; small = new GUIStyle(GUI.skin.label) { fontSize = 13 }; dot = new Texture2D(1, 1); dot.SetPixel(0, 0, Color.white); dot.Apply(); }
            if (error != null) { GUI.Label(new Rect(40, 40, W - 80, 300), "Skybreaker could not start:\n" + error, mid); return; }
            if (hero == null || hero.info == null) return;
            void Text(Rect r, string s, GUIStyle g, Color c, TextAnchor a) { g.alignment = a; g.normal.textColor = new Color(0, 0, 0, .6f * c.a); GUI.Label(new Rect(r.x + 1.5f, r.y + 1.5f, r.width, r.height), s, g); g.normal.textColor = c; GUI.Label(r, s, g); }
            Text(new Rect(24, 18, 500, 40), hero.info.name, big, hero.info.accent, TextAnchor.UpperLeft); Text(new Rect(26, 54, 560, 24), hero.info.role + "  ·  " + hero.info.line, small, Color.white, TextAnchor.UpperLeft);
            Text(new Rect(W - 324, 18, 300, 40), score.ToString("N0"), big, Color.white, TextAnchor.UpperRight); Text(new Rect(W - 324, 54, 300, 24), "destruction", small, Color.white, TextAnchor.UpperRight);
            Text(new Rect(W - 324, H - 64, 300, 40), Mathf.RoundToInt(hero.vel.magnitude * 3.6f) + " km/h", big, Color.white, TextAnchor.LowerRight); Text(new Rect(W - 324, H - 90, 300, 24), Mathf.RoundToInt(hero.Altitude) + " m up", small, Color.white, TextAnchor.LowerRight);
            if (!menu) { GUI.color = new Color(1, 1, 1, .8f); GUI.DrawTexture(new Rect(W / 2 - 1.5f, H / 2 - 1.5f, 3, 3), dot); GUI.color = Color.white; string h = hero.Hint(); if (h != null) Text(new Rect(W / 2 - 200, H - 120, 400, 30), h, mid, Color.white, TextAnchor.MiddleCenter); }
            if (noteT > 0) Text(new Rect(W / 2 - 300, 110, 600, 44), note, big, new Color(1, 1, 1, Mathf.Clamp01(noteT)), TextAnchor.MiddleCenter);
            if (help || menu) Text(new Rect(26, H - 236, 460, 220), hero.Controls + "\n1-6  change hero     R  rebuild the city\nH  hide this     Esc  pause and free the mouse", small, new Color(1, 1, 1, .92f), TextAnchor.LowerLeft);
            if (menu) Text(new Rect(W / 2 - 300, H / 2 - 60, 600, 60), "Paused", big, Color.white, TextAnchor.MiddleCenter);
        }
    }
}
