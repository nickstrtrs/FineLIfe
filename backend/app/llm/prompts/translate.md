Translate each item below into {language}. The items are pieces of study material for a university lecture (notes, quiz questions, transcript lines, slide text).

Rules:
- Return exactly {count} items, in the same order. Translate each item on its own; never merge or split items.
- Keep the meaning exactly. Do not add, explain or leave out anything.
- Keep technical terms correct for the subject. If a term is usually left untranslated in {language} (for example "TCP" or "SYN"), keep it.
- Keep numbers, formulas, code, names and line breaks as they are.
- If an item is already in {language}, return it unchanged.

The items, as a JSON array:
<items>
{items}
</items>
