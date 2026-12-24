using System;
using System.IO;
using System.IO.Compression;
using System.Text;

namespace Skybreaker
{
    /// <summary>Reads the gzip-packed files written by unity/tools/export.js.</summary>
    public sealed class DataReader
    {
        readonly byte[] b;
        int n;

        public DataReader(byte[] packed)
        {
            using (var src = new GZipStream(new MemoryStream(packed), CompressionMode.Decompress))
            using (var dst = new MemoryStream())
            {
                src.CopyTo(dst);
                b = dst.ToArray();
            }
        }

        public bool AtEnd => n >= b.Length;
        public byte U8() => b[n++];
        public short I16() { short v = BitConverter.ToInt16(b, n); n += 2; return v; }
        public int I32() { int v = BitConverter.ToInt32(b, n); n += 4; return v; }
        public float F() { float v = BitConverter.ToSingle(b, n); n += 4; return v; }
        public string S() { int l = I32(); string s = Encoding.UTF8.GetString(b, n, l); n += l; return s; }
        public F3 V3() => new F3(F(), F(), F());
        public Tint Col()
        {
            float r = U8() / 255f, g = U8() / 255f, bl = U8() / 255f, a = U8() / 255f;
            return new Tint { r = r * r * 2, g = g * g * 2, b = bl * bl * 2, a = a };
        }
        public void Expect(string tag)
        {
            string s = S();
            if (s != tag) throw new InvalidDataException("expected " + tag + " but found " + s);
        }
    }

    public struct Tint { public float r, g, b, a; }

    /// <summary>Small vector so the simulation code does not depend on the engine.</summary>
    public struct F3
    {
        public float x, y, z;
        public F3(float x, float y, float z) { this.x = x; this.y = y; this.z = z; }
        public static F3 operator +(F3 a, F3 b) => new F3(a.x + b.x, a.y + b.y, a.z + b.z);
        public static F3 operator -(F3 a, F3 b) => new F3(a.x - b.x, a.y - b.y, a.z - b.z);
        public static F3 operator *(F3 a, float k) => new F3(a.x * k, a.y * k, a.z * k);
        public float Length => (float)Math.Sqrt(x * x + y * y + z * z);
    }
}
