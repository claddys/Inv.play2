using System.Collections.Generic;

namespace Skybreaker
{
    /// <summary>One exported mesh with its material settings. Arrays are plain floats so Unity code can wrap them as needed.</summary>
    public sealed class MeshData
    {
        public string name, texture, orm, glow;
        public float cr, cg, cb, rough, metal;
        public int flags;
        public F3[] pos, nrm;
        public float[] uv;
        public Tint[] col;
        public byte[] skin;     // 4 bone indices + 4 weights per vertex, or null
        public int[] tris;
        public bool Cutout => (flags & 1) != 0;
        public bool TwoSided => (flags & 2) != 0;
        public bool Water => (flags & 4) != 0;
        public bool Skinned => (flags & 8) != 0;
        public bool Overlay => (flags & 16) != 0;

        public static MeshData Read(DataReader r)
        {
            var m = new MeshData { name = r.S(), texture = r.S(), orm = r.S(), glow = r.S(), cr = r.F(), cg = r.F(), cb = r.F(), rough = r.F(), metal = r.F(), flags = r.I32() };
            int n = r.I32();
            m.pos = new F3[n]; m.nrm = new F3[n]; m.uv = new float[n * 2]; m.col = new Tint[n];
            if (m.Skinned) m.skin = new byte[n * 8];
            for (int i = 0; i < n; i++)
            {
                m.pos[i] = r.V3();
                m.nrm[i] = new F3(r.I16() / 32767f, r.I16() / 32767f, r.I16() / 32767f);
                m.uv[i * 2] = r.F(); m.uv[i * 2 + 1] = r.F();
                m.col[i] = r.Col();
                if (m.Skinned) for (int k = 0; k < 8; k++) m.skin[i * 8 + k] = r.U8();
            }
            m.tris = new int[r.I32()];
            for (int i = 0; i < m.tris.Length; i++) m.tris[i] = r.I32();
            return m;
        }
    }

    public struct Placement { public F3 pos; public float qx, qy, qz, qw; public F3 scale; public Tint tint; }

    public sealed class InstanceSet { public MeshData mesh; public Placement[] items; }
    public sealed class CarType { public MeshData mesh; public float radius, halfHeight, mass, length, width; }
    public struct CarSpot { public int type; public Placement at; }

    public sealed class SceneryData
    {
        public readonly List<MeshData> ground = new List<MeshData>();
        public readonly List<float> groundY = new List<float>();
        public readonly List<InstanceSet> sets = new List<InstanceSet>();
        public readonly List<CarType> carTypes = new List<CarType>();
        public CarSpot[] cars;

        static Placement ReadPlace(DataReader r) => new Placement { pos = r.V3(), qx = r.F(), qy = r.F(), qz = r.F(), qw = r.F(), scale = new F3(1, 1, 1) };

        public static SceneryData Read(byte[] packed)
        {
            var r = new DataReader(packed); r.Expect("SBMESH1");
            var s = new SceneryData();
            for (int i = r.I32(); i > 0; i--) { s.ground.Add(MeshData.Read(r)); s.groundY.Add(r.F()); }
            for (int i = r.I32(); i > 0; i--)
            {
                var set = new InstanceSet { mesh = MeshData.Read(r) };
                set.items = new Placement[r.I32()];
                for (int k = 0; k < set.items.Length; k++) { var p = ReadPlace(r); p.scale = r.V3(); p.tint = r.Col(); set.items[k] = p; }
                s.sets.Add(set);
            }
            for (int i = r.I32(); i > 0; i--) s.carTypes.Add(new CarType { mesh = MeshData.Read(r), radius = r.F(), halfHeight = r.F(), mass = r.F(), length = r.F(), width = r.F() });
            s.cars = new CarSpot[r.I32()];
            for (int i = 0; i < s.cars.Length; i++) { int t = r.I32(); var p = ReadPlace(r); p.tint = r.Col(); s.cars[i] = new CarSpot { type = t, at = p }; }
            return s;
        }
    }

    public sealed class BoneData { public string name; public int parent; public F3 rest, bind; }
    public sealed class PartData { public string bone; public bool cape; public Placement local; public MeshData mesh; }

    /// <summary>A recorded animation: per frame the hips offset and one rotation per joint, at 30 frames a second.</summary>
    public sealed class ClipData
    {
        public string name;
        public bool loop;
        public float info;      // attacks: time of impact in seconds; gaits: ground speed the cycle was recorded at
        public int frames, stride;
        public float[] data;    // stride = 3 + joints * 4
        public float Length => frames / 30f;
    }

    public sealed class HeroData
    {
        public string id;
        public float height, footY, headY, cruise, boost, accel, turn, radius, throwSpeed, slam, punch, power, run, sprint, scale;
        public bool brute, flies;
        public float inkR, inkG, inkB;
        public BoneData[] bones;
        public MeshData body;
        public PartData[] parts;
        public string[] joints;
        public readonly Dictionary<string, ClipData> clips = new Dictionary<string, ClipData>();

        public static HeroData Read(byte[] packed)
        {
            var r = new DataReader(packed); r.Expect("SBHERO1");
            var h = new HeroData { id = r.S(), height = r.F(), footY = r.F(), headY = r.F(), cruise = r.F(), boost = r.F(), accel = r.F(), turn = r.F(), radius = r.F(), throwSpeed = r.F(), slam = r.F(), punch = r.F(), power = r.F(), run = r.F(), sprint = r.F(), scale = r.F() };
            h.brute = r.U8() == 1; h.flies = r.U8() == 1; h.inkR = r.F(); h.inkG = r.F(); h.inkB = r.F();
            h.bones = new BoneData[r.I32()];
            for (int i = 0; i < h.bones.Length; i++) h.bones[i] = new BoneData { name = r.S(), parent = r.I32(), rest = r.V3(), bind = r.V3() };
            h.body = MeshData.Read(r);
            h.parts = new PartData[r.I32()];
            for (int i = 0; i < h.parts.Length; i++)
            {
                var p = new PartData { bone = r.S(), cape = r.U8() == 1 };
                p.local = new Placement { pos = r.V3(), qx = r.F(), qy = r.F(), qz = r.F(), qw = r.F() };
                float s = r.F(); p.local.scale = new F3(s, s, s); p.mesh = MeshData.Read(r); h.parts[i] = p;
            }
            h.joints = new string[r.I32()];
            for (int i = 0; i < h.joints.Length; i++) h.joints[i] = r.S();
            for (int c = r.I32(); c > 0; c--)
            {
                var k = new ClipData { name = r.S(), loop = r.U8() == 1, info = r.F(), frames = r.I32(), stride = 3 + h.joints.Length * 4 };
                k.data = new float[k.frames * k.stride];
                for (int f = 0, o = 0; f < k.frames; f++)
                {
                    for (int i = 0; i < 3; i++) k.data[o++] = r.F();
                    for (int i = 3; i < k.stride; i++) k.data[o++] = r.I16() / 32767f;
                }
                h.clips[k.name] = k;
            }
            return h;
        }
    }
}
