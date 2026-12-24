Shader "Skybreaker/Water"
{
    Properties { _Waves ("Waves (plain texture, not a normal map)", 2D) = "gray" {} _Color ("Colour", Color) = (0.17,0.36,0.45,1) }
    SubShader
    {
        Tags { "RenderType"="Opaque" }
        CGPROGRAM
        #pragma surface surf Standard fullforwardshadows
        #pragma target 3.0
        sampler2D _Waves; fixed4 _Color;
        struct Input { float2 uv_Waves; float4 color : COLOR; };
        void surf (Input i, inout SurfaceOutputStandard o)
        {
            float3 a = tex2D(_Waves, i.uv_Waves + _Time.y * float2(0.011, 0.006)).xyz * 2 - 1;
            float3 b = tex2D(_Waves, i.uv_Waves * 2.3 + float2(0.37, 0.71) + _Time.y * float2(-0.009, 0.013)).xyz * 2 - 1;
            o.Normal = normalize(float3((a.xy + b.xy) * 0.35, 1));
            o.Albedo = _Color.rgb * i.color.rgb;
            o.Smoothness = 0.88;
        }
        ENDCG
    }
    FallBack "Diffuse"
}
