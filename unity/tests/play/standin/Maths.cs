// A stand-in for the parts of UnityEngine the game uses, so the real game code can run in a plain console program.
// Not a renderer: it keeps transforms, meshes and draw calls so Run.cs can check them and write them out for pictures.
using System;
using System.Collections.Generic;
using System.Linq;
namespace UnityEngine
{
    public static class Mathf
    {
        public const float PI = MathF.PI, Rad2Deg = 57.29578f, Deg2Rad = 0.01745329f;
        public static float Sin(float a) => MathF.Sin(a); public static float Cos(float a) => MathF.Cos(a); public static float Acos(float a) => MathF.Acos(a); public static float Atan(float a) => MathF.Atan(a); public static float Atan2(float a, float b) => MathF.Atan2(a, b);
        public static float Sqrt(float a) => MathF.Sqrt(a); public static float Abs(float a) => MathF.Abs(a); public static float Pow(float a, float b) => MathF.Pow(a, b); public static float Exp(float a) => MathF.Exp(a); public static float Sign(float a) => a < 0 ? -1 : 1; public static float Floor(float a) => MathF.Floor(a);
        public static float Min(float a, float b) => a < b ? a : b; public static float Max(float a, float b) => a > b ? a : b; public static int Min(int a, int b) => a < b ? a : b; public static int Max(int a, int b) => a > b ? a : b;
        public static float Clamp(float v, float a, float b) => v < a ? a : v > b ? b : v; public static int Clamp(int v, int a, int b) => v < a ? a : v > b ? b : v; public static float Clamp01(float v) => Clamp(v, 0, 1);
        public static float Lerp(float a, float b, float t) => a + (b - a) * Clamp01(t); public static float InverseLerp(float a, float b, float v) => a == b ? 0 : Clamp01((v - a) / (b - a)); public static float SmoothStep(float a, float b, float t) { t = Clamp01(t); t = t * t * (3 - 2 * t); return b * t + a * (1 - t); }
        public static int FloorToInt(float a) => (int)MathF.Floor(a); public static int RoundToInt(float a) => (int)MathF.Round(a); public static float Repeat(float t, float l) => Clamp(t - MathF.Floor(t / l) * l, 0, l);
        public static float DeltaAngle(float a, float b) { float d = Repeat(b - a, 360); return d > 180 ? d - 360 : d; } public static float PerlinNoise(float x, float y) => .5f + .5f * MathF.Sin(x * 1.7f + MathF.Sin(y * 2.3f));
    }
    public struct Vector2 { public float x, y; public Vector2(float x, float y) { this.x = x; this.y = y; } public float magnitude => MathF.Sqrt(x * x + y * y); public Vector2 normalized { get { float m = magnitude; return m > 1e-5f ? new Vector2(x / m, y / m) : default; } } public static Vector2 operator *(Vector2 a, float k) => new Vector2(a.x * k, a.y * k); }
    public struct Vector2Int : IEquatable<Vector2Int> { public int x, y; public Vector2Int(int x, int y) { this.x = x; this.y = y; } public bool Equals(Vector2Int o) => x == o.x && y == o.y; public override int GetHashCode() => x * 73856093 ^ y * 19349663; }
    public struct Vector3Int : IEquatable<Vector3Int> { public int x, y, z; public Vector3Int(int x, int y, int z) { this.x = x; this.y = y; this.z = z; } public bool Equals(Vector3Int o) => x == o.x && y == o.y && z == o.z; public override int GetHashCode() => x * 73856093 ^ y * 19349663 ^ z * 83492791; public static Vector3Int operator +(Vector3Int a, Vector3Int b) => new Vector3Int(a.x + b.x, a.y + b.y, a.z + b.z); public static implicit operator Vector3(Vector3Int a) => new Vector3(a.x, a.y, a.z); }
    public struct Vector4 { public float x, y, z, w; public Vector4(float x, float y, float z, float w) { this.x = x; this.y = y; this.z = z; this.w = w; } public static implicit operator Vector3(Vector4 v) => new Vector3(v.x, v.y, v.z); }
    public struct Vector3
    {
        public float x, y, z; public Vector3(float x, float y, float z) { this.x = x; this.y = y; this.z = z; }
        public static Vector3 zero => default; public static Vector3 one => new Vector3(1, 1, 1); public static Vector3 up => new Vector3(0, 1, 0); public static Vector3 down => new Vector3(0, -1, 0); public static Vector3 forward => new Vector3(0, 0, 1); public static Vector3 right => new Vector3(1, 0, 0);
        public float sqrMagnitude => x * x + y * y + z * z; public float magnitude => MathF.Sqrt(sqrMagnitude); public Vector3 normalized { get { float m = magnitude; return m > 1e-5f ? this / m : zero; } } public void Normalize() { this = normalized; }
        public static Vector3 operator +(Vector3 a, Vector3 b) => new Vector3(a.x + b.x, a.y + b.y, a.z + b.z); public static Vector3 operator -(Vector3 a, Vector3 b) => new Vector3(a.x - b.x, a.y - b.y, a.z - b.z); public static Vector3 operator -(Vector3 a) => new Vector3(-a.x, -a.y, -a.z); public static Vector3 operator *(Vector3 a, float k) => new Vector3(a.x * k, a.y * k, a.z * k); public static Vector3 operator *(float k, Vector3 a) => a * k; public static Vector3 operator /(Vector3 a, float k) => new Vector3(a.x / k, a.y / k, a.z / k);
        public static float Dot(Vector3 a, Vector3 b) => a.x * b.x + a.y * b.y + a.z * b.z; public static Vector3 Cross(Vector3 a, Vector3 b) => new Vector3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); public static float Distance(Vector3 a, Vector3 b) => (a - b).magnitude; public static Vector3 Scale(Vector3 a, Vector3 b) => new Vector3(a.x * b.x, a.y * b.y, a.z * b.z);
        public static Vector3 Max(Vector3 a, Vector3 b) => new Vector3(MathF.Max(a.x, b.x), MathF.Max(a.y, b.y), MathF.Max(a.z, b.z)); public static Vector3 Min(Vector3 a, Vector3 b) => new Vector3(MathF.Min(a.x, b.x), MathF.Min(a.y, b.y), MathF.Min(a.z, b.z)); public static Vector3 Lerp(Vector3 a, Vector3 b, float t) => a + (b - a) * Mathf.Clamp01(t); public static Vector3 ClampMagnitude(Vector3 a, float m) => a.sqrMagnitude > m * m ? a.normalized * m : a; public static Vector3 ProjectOnPlane(Vector3 v, Vector3 n) { float d = Dot(n, n); return d < 1e-9f ? v : v - n * (Dot(v, n) / d); }
        public static Vector3 RotateTowards(Vector3 a, Vector3 b, float rad, float mag) { float an = MathF.Acos(Mathf.Clamp(Dot(a.normalized, b.normalized), -1, 1)); if (an < 1e-5f) return b; Vector3 ax = Cross(a, b); if (ax.magnitude < 1e-5f) ax = Cross(a, MathF.Abs(a.y) < .9f ? up : right); return Quaternion.AngleAxis(MathF.Min(rad, an) * Mathf.Rad2Deg, ax) * a; }
    }
    public struct Quaternion
    {
        public float x, y, z, w; public Quaternion(float x, float y, float z, float w) { this.x = x; this.y = y; this.z = z; this.w = w; } public static Quaternion identity => new Quaternion(0, 0, 0, 1);
        public static Quaternion AngleAxis(float deg, Vector3 a) { a = a.normalized; float h = deg * Mathf.Deg2Rad / 2, s = MathF.Sin(h); return new Quaternion(a.x * s, a.y * s, a.z * s, MathF.Cos(h)); }
        public static Quaternion operator *(Quaternion a, Quaternion b) => new Quaternion(a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, a.w * b.y + a.y * b.w + a.z * b.x - a.x * b.z, a.w * b.z + a.z * b.w + a.x * b.y - a.y * b.x, a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z);
        public static Vector3 operator *(Quaternion q, Vector3 v) { var u = new Vector3(q.x, q.y, q.z); return u * (2 * Vector3.Dot(u, v)) + v * (q.w * q.w - Vector3.Dot(u, u)) + Vector3.Cross(u, v) * (2 * q.w); }
        public static Quaternion Euler(float x, float y, float z) => AngleAxis(y, Vector3.up) * AngleAxis(x, Vector3.right) * AngleAxis(z, Vector3.forward); public static Quaternion Inverse(Quaternion q) => new Quaternion(-q.x, -q.y, -q.z, q.w);
        public static Quaternion Slerp(Quaternion a, Quaternion b, float t) { t = Mathf.Clamp01(t); float d = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w, s = d < 0 ? -1 : 1; d = MathF.Min(1, MathF.Abs(d)); float th = MathF.Acos(d), p, q; if (th < 1e-3f) { p = 1 - t; q = t; } else { p = MathF.Sin((1 - t) * th) / MathF.Sin(th); q = MathF.Sin(t * th) / MathF.Sin(th); } q *= s; return Norm(new Quaternion(a.x * p + b.x * q, a.y * p + b.y * q, a.z * p + b.z * q, a.w * p + b.w * q)); }
        static Quaternion Norm(Quaternion q) { float l = MathF.Sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w); return l < 1e-9f ? identity : new Quaternion(q.x / l, q.y / l, q.z / l, q.w / l); }
        public static float Angle(Quaternion a, Quaternion b) => 2 * MathF.Acos(MathF.Min(1, MathF.Abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w))) * Mathf.Rad2Deg;
        public static Quaternion LookRotation(Vector3 f, Vector3 up) { f = f.normalized; if (f.sqrMagnitude < .5f) return identity; var r = Vector3.Cross(up, f).normalized; if (r.sqrMagnitude < .5f) r = Vector3.Cross(MathF.Abs(f.y) < .9f ? Vector3.up : Vector3.forward, f).normalized; var u = Vector3.Cross(f, r); return Basis(r, u, f); }
        static Quaternion Basis(Vector3 r, Vector3 u, Vector3 f)
        {
            float m00 = r.x, m10 = r.y, m20 = r.z, m01 = u.x, m11 = u.y, m21 = u.z, m02 = f.x, m12 = f.y, m22 = f.z, t = m00 + m11 + m22, s;
            if (t > 0) { s = MathF.Sqrt(t + 1) * 2; return Norm(new Quaternion((m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4)); }
            if (m00 > m11 && m00 > m22) { s = MathF.Sqrt(1 + m00 - m11 - m22) * 2; return Norm(new Quaternion(s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s)); }
            if (m11 > m22) { s = MathF.Sqrt(1 + m11 - m00 - m22) * 2; return Norm(new Quaternion((m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s)); }
            s = MathF.Sqrt(1 + m22 - m00 - m11) * 2; return Norm(new Quaternion((m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s));
        }
        public static Quaternion FromToRotation(Vector3 a, Vector3 b) { a = a.normalized; b = b.normalized; var c = Vector3.Cross(a, b); float d = Vector3.Dot(a, b); if (d < -.9999f) return AngleAxis(180, MathF.Abs(a.x) < .9f ? Vector3.Cross(a, Vector3.right) : Vector3.Cross(a, Vector3.up)); return Norm(new Quaternion(c.x, c.y, c.z, 1 + d)); }
    }
    public struct Matrix4x4
    {
        public float m00, m10, m20, m30, m01, m11, m21, m31, m02, m12, m22, m32, m03, m13, m23, m33; public static Matrix4x4 zero => default; public static Matrix4x4 identity => TRS(Vector3.zero, Quaternion.identity, Vector3.one);
        public static Matrix4x4 TRS(Vector3 p, Quaternion q, Vector3 s) { Vector3 a = q * Vector3.right * s.x, b = q * Vector3.up * s.y, c = q * Vector3.forward * s.z; return new Matrix4x4 { m00 = a.x, m10 = a.y, m20 = a.z, m01 = b.x, m11 = b.y, m21 = b.z, m02 = c.x, m12 = c.y, m22 = c.z, m03 = p.x, m13 = p.y, m23 = p.z, m33 = 1 }; }
        public static Matrix4x4 Translate(Vector3 p) => TRS(p, Quaternion.identity, Vector3.one); public static Matrix4x4 Scale(Vector3 s) => TRS(Vector3.zero, Quaternion.identity, s); public Vector4 GetColumn(int i) => i == 0 ? new Vector4(m00, m10, m20, m30) : i == 1 ? new Vector4(m01, m11, m21, m31) : i == 2 ? new Vector4(m02, m12, m22, m32) : new Vector4(m03, m13, m23, m33);
        public Vector3 MultiplyPoint3x4(Vector3 v) => new Vector3(m00 * v.x + m01 * v.y + m02 * v.z + m03, m10 * v.x + m11 * v.y + m12 * v.z + m13, m20 * v.x + m21 * v.y + m22 * v.z + m23); public Vector3 MultiplyVector(Vector3 v) => new Vector3(m00 * v.x + m01 * v.y + m02 * v.z, m10 * v.x + m11 * v.y + m12 * v.z, m20 * v.x + m21 * v.y + m22 * v.z);
        public static Matrix4x4 operator *(Matrix4x4 a, Matrix4x4 b) { Vector3 x = a.MultiplyVector(b.GetColumn(0)), y = a.MultiplyVector(b.GetColumn(1)), z = a.MultiplyVector(b.GetColumn(2)), p = a.MultiplyPoint3x4(b.GetColumn(3)); return new Matrix4x4 { m00 = x.x, m10 = x.y, m20 = x.z, m01 = y.x, m11 = y.y, m21 = y.z, m02 = z.x, m12 = z.y, m22 = z.z, m03 = p.x, m13 = p.y, m23 = p.z, m33 = 1 }; }
    }
    public struct Color
    {
        public float r, g, b, a; public Color(float r, float g, float b, float a = 1) { this.r = r; this.g = g; this.b = b; this.a = a; } public static Color white => new Color(1, 1, 1); public static Color gray => new Color(.5f, .5f, .5f); public static Color operator *(Color c, float k) => new Color(c.r * k, c.g * k, c.b * k, c.a * k); public static Color Lerp(Color a, Color b, float t) => new Color(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t, a.a + (b.a - a.a) * t);
        static float G(float v) => v <= .0031308f ? v * 12.92f : 1.055f * MathF.Pow(v, 1 / 2.4f) - .055f; public Color gamma => new Color(G(r), G(g), G(b), a);
    }
    public struct Bounds { public Vector3 min, max; public Bounds(Vector3 c, Vector3 s) { min = c - s * .5f; max = c + s * .5f; } public void Encapsulate(Bounds b) { min = Vector3.Min(min, b.min); max = Vector3.Max(max, b.max); } public float SqrDistance(Vector3 p) => (Vector3.Max(Vector3.zero, Vector3.Max(min - p, p - max))).sqrMagnitude; }
    public struct Plane { }
    public static class Random
    {
        public struct State { public System.Random r; } static System.Random r = new System.Random(5); public static State state { get => new State { r = r }; set => r = value.r; } public static void InitState(int s) { r = new System.Random(s); } public static float value => (float)r.NextDouble(); public static float Range(float a, float b) => a + (b - a) * value; public static int Range(int a, int b) => r.Next(a, b);
        public static Vector3 onUnitSphere { get { while (true) { var v = new Vector3(Range(-1f, 1f), Range(-1f, 1f), Range(-1f, 1f)); if (v.sqrMagnitude > .01f && v.sqrMagnitude < 1) return v.normalized; } } } public static Vector3 insideUnitSphere => onUnitSphere * MathF.Cbrt(value); public static Quaternion rotation => Quaternion.AngleAxis(value * 360, onUnitSphere);
    }
}
