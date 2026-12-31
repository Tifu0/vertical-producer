// node repartidor.mjs <batch> <folder> [track1 track2 track3]: writes 1.json, 2.json and 3.json
import { readFileSync, writeFileSync } from "node:fs";
const [batch, folder, ...tracks] = process.argv.slice(2);
const base = JSON.parse(readFileSync(".claude/skills/story/variant.example.json", "utf8"));
const [M, F] = base.story.cast.map((c) => c.voice_id);
const KEYS = ["height", "skin", "eyes", "hair", "hair_style", "outfit", "top", "bottom", "accent"];
const who = (id, name, personality, voice_id, ...look) =>
  ({ id, name, personality, voice_id, look: Object.fromEntries(KEYS.map((k, i) => [k, look[i]])) });
// cue|zoom|emoji
const beat = (b) => { const [cue, zoom, emoji] = b.split("|"); return { cue, zoom: zoom || null, popup: emoji ? { emoji } : null }; };
// speaker, text, framing, on, "id action mood" of each actor, beats, prop, set
const V = [
  { hook: "question", style: "soft_blocks", set: "kitchen", title: "¿Quién ha pedido esta pizza?",
    premise: "Un repartidor se cuela en la cocina de Marta con una pizza que nadie ha pedido y se niega a irse.",
    ending: "La pizza la había encargado él mismo para no pasar solo su cumpleaños, y Marta le invita a sentarse.",
    copy: ["Marta no ha pedido nada. Toni no piensa irse.", "¿Tú le dejarías quedarse?", "Entró por la ventana, pero con mucha profesionalidad", "Una pizza sin dueño y un repartidor sin prisa."],
    cast: [who("toni", "Toni", "Orgulloso de su trabajo, disimula fatal", M, "adult", "#e0a070", "#3a2418", "#2b1d18", "cap", "shirt", "#e5483f", "#2f3a5c", "#ffd23f"),
      who("marta", "Marta", "Seca por fuera, blanda por dentro", F, "adult", "#8d5a3b", "#2b1a10", "#1f1a24", "buns", "hoodie", "#38a58d", "#3b3f66", "#ffb347")],
    lines: [
      ["toni", "¿Quién ha pedido esta pizza?", "medium", null, ["toni walk_in happy", "marta idle surprised"], ["esta pizza|hit|🍕"], "pizza held toni"],
      ["marta", "Yo no. Y has entrado por la ventana.", "close_up", "marta", ["toni idle happy", "marta idle angry"], ["por la ventana|punch|🪟"], "pizza held toni"],
      ["toni", "La puerta estaba cerrada. Soy un profesional.", "medium", "toni", ["toni idle smug"], ["un profesional|punch|😎"], "pizza held toni"],
      ["marta", "Aquí nadie ha pedido nada. Vete.", "medium", null, ["toni idle neutral", "marta point angry"], ["Vete|punch|👋"], "pizza held toni"],
      ["toni", "No puedo. Si no la entrego, me la tengo que comer yo.", "close_up", "toni", ["toni idle sad"], ["No puedo|punch|", "comer yo|punch|😩"]],
      ["marta", "¿Y eso es malo?", "close_up", "marta", ["marta shrug neutral"], ["malo|punch|"]],
      ["toni", "Llevo nueve esta semana.", "medium", null, ["toni think sad", "marta idle surprised"], ["nueve|hit|🤢"]],
      ["marta", "Espera. ¿Qué nombre pone en el pedido?", "medium", null, ["toni idle scared", "marta think neutral"], ["Qué nombre|punch|🤔"]],
      ["toni", "Pone Toni. Qué casualidad, como yo.", "close_up", "toni", ["toni idle scared"], ["Toni|punch|👀"]],
      ["marta", "Toni, la has pedido tú.", "close_up", "marta", ["marta idle smug"], ["pedido tú|hit|"]],
      ["toni", "Es que hoy es mi cumpleaños.", "close_up", "toni", ["toni idle sad"], ["mi cumpleaños|punch|🎂"]],
      ["marta", "Anda, siéntate. ¿Has traído algo más?", "medium", null, ["toni idle sad", "marta idle happy"], ["siéntate|punch|🥹"]],
      ["toni", "Otras nueve pizzas. ¿Te vale?", "medium", null, ["toni cheer happy", "marta idle surprised"], ["nueve pizzas|punch|🍕"]]] },
  { hook: "paradox", style: "ink_toon", set: "street", title: "Un pedido que llega antes de pedirlo",
    premise: "Una repartidora lleva a Hugo un paquete que él todavía no ha encargado y no se mueve hasta que firme.",
    ending: "Hugo recuerda su aniversario, corre con la caja y ella confiesa que siempre funciona porque va vacía.",
    copy: ["Iris entrega un paquete un día antes de que lo pidas.", "¿Qué habrías hecho tú?", "Llegar antes de tiempo también es un negocio", "El reparto más rápido del mundo tiene truco."],
    cast: [who("hugo", "Hugo", "Despistado y con prisa", M, "tall", "#f0c29a", "#2d4a6b", "#b5561f", "short", "hoodie", "#3b7fd4", "#39324f", "#f4f1e8"),
      who("iris", "Iris", "Tranquila, sabe siempre más que tú", F, "adult", "#c98a5e", "#2f5d3a", "#2a1f3d", "cap", "dungarees", "#fff0d6", "#c2457d", "#ff8a3d")],
    lines: [
      ["iris", "Tu pedido ha llegado un día antes de que lo pidas.", "medium", "iris", ["iris idle smug"], ["un día antes|hit|📦"], "gift held iris"],
      ["hugo", "Yo no he pedido nada.", "close_up", "hugo", ["hugo idle neutral"], ["nada|punch|"]],
      ["iris", "Todavía no. Lo pides mañana.", "medium", null, ["hugo idle surprised", "iris idle smug"], ["mañana|punch|⏳"], "gift held iris"],
      ["hugo", "¿Y qué se supone que es?", "medium", null, ["hugo point neutral", "iris idle neutral"], ["qué se supone|punch|🤨"], "gift held iris"],
      ["iris", "Un regalo de disculpa para tu novia.", "close_up", "iris", ["iris idle smug"], ["disculpa|punch|💐"], "gift held iris"],
      ["hugo", "¿Disculpa? ¡Si no he hecho nada!", "medium", null, ["hugo shrug angry", "iris idle smug"], ["no he hecho|punch|"], "gift held iris"],
      ["iris", "Exacto. Y de aquí no me muevo hasta que firmes.", "medium", "iris", ["iris idle neutral"], ["Exacto|punch|", "firmes|punch|✍️"], "gift held iris"],
      ["hugo", "Espera. ¿Qué día es hoy?", "close_up", "hugo", ["hugo think scared"], ["Qué día|punch|"]],
      ["iris", "Vuestro aniversario.", "close_up", "iris", ["iris idle smug"], ["aniversario|hit|💔"], "gift held iris"],
      ["hugo", "¡Dámelo ahora mismo! ¡Y quédate con el cambio!", "wide", null, ["hugo walk_out scared", "iris idle happy"], ["ahora mismo|punch|", "el cambio|punch|💸"], "gift held hugo"],
      ["iris", "Siempre funciona. Y la caja va vacía.", "medium", "iris", ["iris idle smug"], ["funciona|punch|", "vacía|punch|🤫"]]] },
  { hook: "mistake", style: "soft_blocks", set: "street", title: "Tu error fue abrir la puerta",
    premise: "Una repartidora trae a Gus una pizza que no ha encargado y no se marcha sin sus cinco estrellas.",
    ending: "Lola pretendía quedarse a vivir en la habitación que se alquila, pero era en el piso de arriba.",
    copy: ["Gus abre la puerta. Error.", "¿Cuántas estrellas le das?", "Cinco estrellas o no se va", "Nunca abras sin mirar la valoración."],
    cast: [who("gus", "Gus", "Educado hasta que es demasiado tarde", M, "tall", "#f4d0b0", "#3f6b4f", "#d9a441", "bald", "shirt", "#8a5fd0", "#2f3350", "#ffcf3f"),
      who("lola", "Lola", "Encantadora y ligeramente amenazante", F, "adult", "#e8b088", "#3a2418", "#3fa0c8", "long", "hoodie", "#ffb52e", "#4a3a6a", "#ef5da8")],
    lines: [
      ["lola", "Has cometido un error: abrirme la puerta.", "close_up", "lola", ["lola idle smug"], ["un error|hit|🚪"]],
      ["gus", "¿Quién eres? No he pedido nada.", "medium", null, ["gus idle surprised", "lola idle smug"], ["No he pedido|punch|"], "pizza held lola"],
      ["lola", "No me voy de aquí sin mis cinco estrellas.", "medium", "lola", ["lola idle angry"], ["cinco estrellas|punch|⭐"], "pizza held lola"],
      ["gus", "Vale, vale. Te pongo cinco.", "medium", "gus", ["gus idle scared"], ["Te pongo|punch|😰"], "phone held gus"],
      ["lola", "Ahora escribe un comentario. Con cariño.", "close_up", "lola", ["lola idle happy"], ["Con cariño|punch|🥰"], "pizza held lola"],
      ["gus", "Muy amable y un poco peligrosa.", "close_up", "gus", ["gus think neutral"], ["peligrosa|punch|"]],
      ["lola", "Quita lo de peligrosa.", "close_up", "lola", ["lola idle angry"], ["peligrosa|hit|😈"]],
      ["gus", "Quitado. ¿Ya te vas?", "medium", null, ["gus shrug scared", "lola idle smug"], ["Ya te vas|punch|🙏"], "pizza held lola"],
      ["lola", "No. Me quedo a vivir. He visto que alquilas una habitación.", "medium", null, ["gus idle surprised", "lola cheer happy"], ["a vivir|punch|🧳", "una habitación|punch|"]],
      ["gus", "¡Eso es en el piso de arriba!", "medium", null, ["gus point angry", "lola idle surprised"], ["de arriba|hit|☝️"]],
      ["lola", "Vaya. ¿Y tú cuántas estrellas le das a mi orientación?", "close_up", "lola", ["lola shrug smug"], ["Vaya|punch|", "mi orientación|punch|🧭"]]] },
];
const day = batch.slice(4);
V.forEach((v, i) => {
  const [yt, ig, tk, x] = v.copy;
  const facts = tracks[i] ? [...base.compliance.ai_facts.filter((f) => f !== "background_music"), "background_music"] : base.compliance.ai_facts;
  const scenes = v.lines.map(([speaker, text, framing, on, actors, beats, prop], n) => {
    const [name, motion, by] = prop?.split(" ") ?? [];
    return { id: `sc_l${String(n + 1).padStart(2, "0")}`, renderer: "hyperframes", template: "story_3d", template_vars: {}, media_assets: [],
      duration_sec: Math.round((text.length / 13 + 0.9) * 10) / 10, caption_text: text, tts_spoken_text: text,
      shot: { speaker, set: v.set, camera: { framing, on }, actors: actors.map((a) => { const [id, action, mood] = a.split(" "); return { id, action, mood }; }),
        ...(prop ? { prop: { name, motion, by } } : {}), beats: beats.map(beat) } };
  });
  const m = { ...base, variant_id: `var_${day}_${i + 1}`, batch_id: batch, campaign_id: "camp_repartidor", hook_strategy: v.hook,
    compliance: { ...base.compliance, ai_facts: facts }, audio: { ...base.audio, music_track: tracks[i] ?? null },
    story: { premise: v.premise, ending: v.ending, style: v.style, cast: v.cast }, scenes,
    platform_copy: { youtube: { title: v.title, description: yt }, instagram: { caption: ig }, tiktok: { caption: tk }, x: { text: x } } };
  writeFileSync(`${folder}/${i + 1}.json`, JSON.stringify(m, null, 2));
  console.log(i + 1, scenes.reduce((s, c) => s + c.duration_sec, 0).toFixed(1), "s");
});
