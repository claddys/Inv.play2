// Comic look for the heroes: three light steps, a hard highlight, a lit rim and an ink outline.
Shader "Skybreaker/Hero"
{
    Properties
    {
        _MainTex ("Albedo", 2D) = "white" {}
        _ORM ("Roughness (G) Metal (B)", 2D) = "gray" {}
        _Glow ("Glow", 2D) = "black" {}
        _GlowTint ("Glow tint", Color) = (1,1,1,1)
        _Ink ("Ink colour", Color) = (0.03,0.03,0.05,1)
        [Enum(UnityEngine.Rendering.CullMode)] _Cull ("Cull", Float) = 2
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" }
        Cull [_Cull]
        CGPROGRAM
        #pragma surface surf Cel fullforwardshadows addshadow
        #pragma target 3.0
        sampler2D _MainTex, _ORM, _Glow;
        fixed4 _GlowTint;
        struct Input { float2 uv_MainTex; float4 color : COLOR; };
        struct SurfaceOutputCel { fixed3 Albedo; fixed3 Normal; fixed3 Emission; half Rough; half Metal; fixed Alpha; };
        half4 LightingCel (SurfaceOutputCel s, half3 lightDir, half3 viewDir, half atten)
        {
            half d = dot(s.Normal, lightDir) * 0.5 + 0.5;
            half ramp = d < 0.5 ? 0.24 : (d < 0.6 ? 0.59 : 1.0);
            half shade = min(ramp, lerp(0.24, 1.0, step(0.4, atten)));
            half nh = saturate(dot(s.Normal, normalize(lightDir + viewDir)));
            half lit = step(0.52, d) * step(0.4, atten);
            half spec = smoothstep(0, 0.02, nh - lerp(0.985, 0.93, s.Rough)) * lit * (1 - smoothstep(0.45, 0.6, s.Rough)) * lerp(0.22, 0.5, s.Metal);
            half rim = step(0.72, 1 - saturate(dot(s.Normal, viewDir))) * step(0.42, d) * 0.16;
            half4 c;
            c.rgb = _LightColor0.rgb * (s.Albedo * shade + spec + rim * (s.Albedo + 0.15));
            c.a = 1;
            return c;
        }
        void surf (Input i, inout SurfaceOutputCel o)
        {
            fixed4 m = tex2D(_ORM, i.uv_MainTex);
            o.Albedo = tex2D(_MainTex, i.uv_MainTex).rgb * i.color.rgb;
            o.Emission = tex2D(_Glow, i.uv_MainTex).rgb * _GlowTint.rgb;
            o.Rough = m.g; o.Metal = m.b; o.Alpha = 1;
        }
        ENDCG
        Pass
        {
            Name "INK"
            Cull Front
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_fog
            #include "UnityCG.cginc"
            fixed4 _Ink;
            struct v2f { float4 pos : SV_POSITION; UNITY_FOG_COORDS(0) };   // the macro brings its own semicolon
            v2f vert (appdata_base v)
            {
                v2f o;
                float depth = -UnityObjectToViewPos(v.vertex).z;
                v.vertex.xyz += v.normal * clamp(depth * 0.0017, 0.0035, 0.035);
                o.pos = UnityObjectToClipPos(v.vertex);
                UNITY_TRANSFER_FOG(o, o.pos);
                return o;
            }
            fixed4 frag (v2f i) : SV_Target { fixed4 c = _Ink; UNITY_APPLY_FOG(i.fogCoord, c); return c; }
            ENDCG
        }
    }
    FallBack "Diffuse"
}
