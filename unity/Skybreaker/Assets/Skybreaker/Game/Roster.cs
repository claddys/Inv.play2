using UnityEngine;

namespace Skybreaker
{
    public sealed class HeroInfo
    {
        public string id, name, role, line; public Color accent;
        public HeroInfo(string id, string name, string role, string line, string hex) { this.id = id; this.name = name; this.role = role; this.line = line; ColorUtility.TryParseHtmlString(hex, out accent); }
        /// <summary>Private project: names from the show. Rename here before any release. Ids are internal and match the exported files.</summary>
        public static readonly HeroInfo[] All =
        {
            new HeroInfo("vanguard", "Invincible", "Powerhouse", "Young, fast and still finding the edge of his strength.", "#ff8a3c"),
            new HeroInfo("warden", "Omni-Man", "Veteran", "Decades of experience behind every punch.", "#c99a52"),
            new HeroInfo("prism", "Atom Eve", "Energy", "The most agile flyer. Her pink constructs come in the next stage.", "#ff5fc8"),
            new HeroInfo("torrak", "Allen the Alien", "Alien bruiser", "Slow to start, very hard to stop.", "#ffb02e"),
            new HeroInfo("malgrim", "Conquest", "Conqueror", "Built to flatten cities.", "#ff2a3c"),
            new HeroInfo("grimhorn", "Battle Beast", "Beast", "Cannot fly. Clears towers in one leap and lands axe first.", "#5cf2a0"),
        };
    }
}
