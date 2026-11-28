// Which costume the mascot wears, from the student's interests (Greek or English).

export type MascotVariant = "sprout" | "dinosaur" | "space" | "sports" | "music" | "gaming" | "cooking" | "movies" | "animals";

const KEYWORDS: [MascotVariant, string[]][] = [
  ["dinosaur", ["δεινόσαυρ", "δεινοσαυρ", "dino", "jurassic", "t-rex", "trex"]],
  ["space", ["διάστημ", "διαστημ", "space", "αστρο", "astro", "πλανήτ", "πλανητ", "planet", "nasa", "rocket", "πύραυλ", "πυραυλ", "galax", "γαλαξ"]],
  ["sports", ["αθλ", "sport", "ποδόσφαιρ", "ποδοσφαιρ", "football", "soccer", "μπάσκετ", "basket", "formula", "f1", "τένις", "tennis", "γυμναστ", "gym", "τρέξιμο", "running", "βόλεϊ", "volley"]],
  ["music", ["μουσικ", "music", "κιθάρ", "κιθαρ", "guitar", "piano", "πιάνο", "πιανο", "τραγούδ", "τραγουδ", "song", "band", "rap", "rock"]],
  ["gaming", ["gaming", "game", "gamer", "παιχνίδ", "παιχνιδ", "minecraft", "fortnite", "pokemon", "βιντεοπαιχν", "playstation", "xbox", "nintendo", "esports"]],
  ["cooking", ["μαγειρ", "cook", "κουζίν", "κουζιν", "chef", "food", "φαγητ", "bake", "baking", "ζαχαροπλαστ", "recipe", "συνταγ"]],
  ["movies", ["ταινί", "ταινι", "movie", "film", "σινεμ", "cinema", "σειρ", "series", "netflix", "anime"]],
  ["animals", ["ζώ", "ζω", "animal", "σκύλ", "σκυλ", "dog", "γάτ", "γατ", "cat", "pet", "κατοικίδ", "κατοικιδ", "άλογ", "αλογ", "horse"]],
];

/** The costume for the first interest that matches a known theme; the plain sprout otherwise. */
export function mascotFor(interests: readonly string[]): MascotVariant {
  for (const interest of interests) {
    const s = interest.toLocaleLowerCase();
    for (const [variant, words] of KEYWORDS) {
      if (words.some((w) => s.includes(w))) return variant;
    }
  }
  return "sprout";
}
