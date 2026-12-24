using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace Skybreaker
{
    /// <summary>Prepares the project the first time it is opened: colour space, input, a scene and the build list. Also under the menu Skybreaker.</summary>
    [InitializeOnLoad]
    public static class ProjectSetup
    {
        const string Scene = "Assets/Skybreaker/Main.unity";
        static ProjectSetup() { EditorApplication.delayCall += () => { if (!File.Exists(Scene) && !Application.isBatchMode) Run(); }; }

        [MenuItem("Skybreaker/Set up project")]
        public static void Run()
        {
            if (EditorApplication.isPlayingOrWillChangePlaymode) return;
            PlayerSettings.colorSpace = ColorSpace.Linear; PlayerSettings.productName = "Skybreaker"; OldInput();
            if (!File.Exists(Scene)) { var s = EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single); EditorSceneManager.SaveScene(s, Scene); }
            else EditorSceneManager.OpenScene(Scene);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(Scene, true) }; AssetDatabase.SaveAssets();
            Debug.Log("Skybreaker is ready. Press Play.");
        }
        // The game reads keyboard and mouse through the classic Input class: make sure it is switched on.
        static void OldInput()
        {
            var all = AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/ProjectSettings.asset"); if (all.Length == 0) return;
            var o = new SerializedObject(all[0]); var p = o.FindProperty("activeInputHandler"); if (p == null || p.intValue != 1) return;
            p.intValue = 2; o.ApplyModifiedProperties(); Debug.LogWarning("Skybreaker switched the classic input system on. Restart Unity once if keys do not respond.");
        }
    }

    /// <summary>Import settings for the exported textures.</summary>
    public sealed class TextureSetup : AssetPostprocessor
    {
        void OnPreprocessTexture()
        {
            if (!assetPath.Contains("/Skybreaker/Resources/Textures/")) return; var t = (TextureImporter)assetImporter; string n = Path.GetFileNameWithoutExtension(assetPath);
            t.sRGBTexture = !(n.EndsWith("_orm") || n == "water_n"); t.mipmapEnabled = true; t.anisoLevel = 6; t.maxTextureSize = 2048; t.wrapMode = n.StartsWith("city_atlas") ? TextureWrapMode.Clamp : TextureWrapMode.Repeat;
        }
    }
}
