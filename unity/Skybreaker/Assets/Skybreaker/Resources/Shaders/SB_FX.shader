// Dust, fire, rings: unlit, soft, coloured per vertex. Set the blend modes on the material for glow.
Shader "Skybreaker/FX"
{
    Properties { _MainTex ("Texture", 2D) = "white" {} _Color ("Colour", Color) = (1,1,1,1) [Enum(UnityEngine.Rendering.BlendMode)] _Src ("Source", Float) = 5 [Enum(UnityEngine.Rendering.BlendMode)] _Dst ("Destination", Float) = 10 }
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" "IgnoreProjector"="True" }
        Blend [_Src] [_Dst]
        ZWrite Off
        Cull Off
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            sampler2D _MainTex; fixed4 _Color;
            struct v2f { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; fixed4 c : COLOR; };
            v2f vert (appdata_full v) { v2f o; o.pos = UnityObjectToClipPos(v.vertex); o.uv = v.texcoord.xy; o.c = v.color * _Color; return o; }
            fixed4 frag (v2f i) : SV_Target { return tex2D(_MainTex, i.uv) * i.c; }
            ENDCG
        }
    }
}
