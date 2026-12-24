// Buildings, streets, props. Vertex colours are linear; their alpha says how much of the per-object tint applies (car paint).
Shader "Skybreaker/Lit"
{
    Properties
    {
        _MainTex ("Albedo", 2D) = "white" {}
        _ORM ("Roughness (G) Metal (B)", 2D) = "white" {}
        _Color ("Colour", Color) = (1,1,1,1)
        _Rough ("Roughness", Range(0,1)) = 0.8
        _Metal ("Metal", Range(0,1)) = 0
        _Cutoff ("Cutoff (-1 = off)", Float) = -1
        _Tint ("Tint", Color) = (1,1,1,1)
        _Tile ("Tile (scale, offset)", Vector) = (1,1,0,0)
        [Enum(UnityEngine.Rendering.CullMode)] _Cull ("Cull", Float) = 2
        _Bias ("Depth bias", Float) = 0
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" }
        Cull [_Cull]
        Offset [_Bias], [_Bias]
        CGPROGRAM
        #pragma surface surf Standard fullforwardshadows vertex:vert addshadow
        #pragma target 3.0
        sampler2D _MainTex, _ORM;
        fixed4 _Color;
        half _Rough, _Metal, _Cutoff;
        struct Input { float2 tuv; float4 vcol; };
        UNITY_INSTANCING_BUFFER_START(Props)
            UNITY_DEFINE_INSTANCED_PROP(float4, _Tint)
            UNITY_DEFINE_INSTANCED_PROP(float4, _Tile)
        UNITY_INSTANCING_BUFFER_END(Props)
        void vert (inout appdata_full v, out Input o)
        {
            UNITY_INITIALIZE_OUTPUT(Input, o);
            float4 t = UNITY_ACCESS_INSTANCED_PROP(Props, _Tile);
            o.tuv = v.texcoord.xy * t.xy + t.zw;
            float4 tint = UNITY_ACCESS_INSTANCED_PROP(Props, _Tint);
            o.vcol = float4(v.color.rgb * lerp(float3(1,1,1), tint.rgb, v.color.a), 1);
        }
        void surf (Input i, inout SurfaceOutputStandard o)
        {
            fixed4 c = tex2D(_MainTex, i.tuv);
            clip(c.a - _Cutoff);
            fixed4 m = tex2D(_ORM, i.tuv);
            o.Albedo = c.rgb * _Color.rgb * i.vcol.rgb;
            o.Smoothness = 1 - saturate(m.g * _Rough);
            o.Metallic = m.b * _Metal;
        }
        ENDCG
    }
    FallBack "Diffuse"
}
