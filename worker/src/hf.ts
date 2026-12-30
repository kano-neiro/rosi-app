// Higgsfield: face templates, prompts and API calls.
import type { Env } from './env'
import { HEROES, HZ_V } from '../../src/heroes'

export const API = 'https://api.higgsfield.ai'
const ORIGINS = ['https://kano-neiro.github.io']
export const MAX_PHOTO = 6 * 1024 * 1024
export const EXPIRES = '86400'

// Template face crops served by the site. Only these ids are accepted.
// style: 'paint' = colored storybook page, 'line' = black-and-white coloring page.
type Tpl = { file: string; hint: string; style: 'paint' | 'line' }
const P = (file: string, hint: string, style: Tpl['style'] = 'paint'): Tpl => ({ file: `faces/${file}.jpg`, hint, style })

const BOY = [
  'a little boy in a golden crown and a royal cape, raising his fist like a brave king',
  'a little boy explorer in a cap with a badge and a jacket, holding a map, in a forest',
  'a little boy in a cap and a jacket with gloves, pointing at a little bird',
  'a little boy in a cap and a jacket drinking from a water bottle, in a forest',
  'a little boy superhero with an eye mask, raising his fist',
  'a little boy astronaut in a space helmet and a spacesuit',
  'a little boy painter in a beret holding a paintbrush',
  'a little boy in an embroidered Kazakh skullcap, smiling with his family around him',
]
const GIRL_BQ = [
  'a curly-haired little girl with flower hair clips in a princess dress, holding a magic wand next to a mirror',
  'a curly-haired little girl in a cap with goggles, holding a map',
  'a curly-haired little girl with flower hair clips, smiling',
  'a curly-haired little girl with a flower hair clip, her hand on her head, smiling',
  'a curly-haired little girl with flower hair clips, smiling with an open mouth',
  'a curly-haired little girl with a flower hair clip, wearing a backpack, smiling',
  'a curly-haired little girl with a flower hair clip, smiling widely',
  'a curly-haired little girl smiling, next to her mother',
]

export const PAGES: Record<string, Tpl> = {
  aiaru_1: P('aiaru_1', 'a winter fairy-tale princess in a blue fur cape holding a teddy bear, with a snowflake tiara'),
  aiaru_2: P('aiaru_2', 'a princess in a yellow ball gown with a golden tiara, in a pink palace room'),
  aiaru_3: P('aiaru_3', 'a girl in a light blue dress with big red hair bows, looking down at a sweet in her hands'),
  aiaru_4: P('aiaru_4', 'a girl in a purple dress with red flowers in her hair, looking at a tiny doll'),
  aiaru_5: P('aiaru_5', 'a girl in a green dress with a big red flower in her hair, holding a teddy bear and looking down'),
  aiaru_6: P('aiaru_6', 'a smiling girl in a light blue ballet dress with blue hair bows, dancing'),
  aiaru_7: P('aiaru_7', 'a smiling girl with a small tiara and long wavy hair in a peach ball gown, dancing'),
  aiaru_8: P('aiaru_8', 'a smiling girl with a golden tiara and long wavy hair in a red ball gown, dancing'),
  aiaru_9: P('aiaru_9', 'a smiling girl with a small tiara in a rainbow dress, seen slightly from the side, pointing'),
  szcover: P('szcover', 'a smiling little boy in a golden crown and a royal cape, sitting on the grass with a book and a puppy'),
  bqgcover: P('bqgcover', 'a smiling little girl with a small golden crown and a pink dress, holding a coloring book'),
}
BOY.forEach((h, i) => {
  PAGES[`szc_${i + 1}`] = P(`szc_${i + 1}`, h)
  PAGES[`szl_${i + 1}`] = P(`szl_${i + 1}`, h, 'line')
})
GIRL_BQ.forEach((h, i) => {
  PAGES[`bqg_${i + 2}`] = P(`bqg_${i + 2}`, h, 'line')
  PAGES[`aidai_${i + 1}`] = P(`aidai_${i + 1}`, h.replace('goggles', 'sunglasses'))
})
// Alikhan (a toddler, the same scenes as Sanzhar): fairy tale and coloring book
const toddler = (h: string) => h.replace('a little boy', 'a toddler boy')
BOY.forEach((h, i) => {
  PAGES[`alk_${i + 1}`] = P(`alk_${i + 1}`, toddler(h))
  PAGES[`alkl_${i + 1}`] = P(`alkl_${i + 1}`, toddler(h), 'line')
})
PAGES.alk_cover = P('alk_cover', 'a toddler boy in a golden crown and a royal blue cape, holding a golden key, sitting on the grass')
// Aiaru's coloring book: the scenes of her fairy tale as outline drawings
for (let i = 1; i <= 8; i++) PAGES[`arl_${i}`] = P(`arl_${i}`, PAGES[`aiaru_${i + 1}`].hint, 'line')
// four children on the carpet, and a coloring page has no colors to tell them apart: say which one
PAGES.arl_8 = P('arl_8', 'four children on a flying carpet; the hero is the second child from the left: a smiling girl with a small tiara, ' +
  'seen slightly from the side, pointing forward with her hand. Replace only this girl; the other three children stay exactly as they are', 'line')
PAGES.arl_cover = P('arl_cover', 'a smiling girl princess with a snowflake tiara in a pink fur coat, hugging a teddy bear')
// Ansar's New Year tale: a baby
const ANS = [
  'a smiling baby boy in a cream embroidered vest, sitting on a cloud with a lantern at night',
  'a laughing baby boy in yellow overalls standing at a window',
  'a smiling baby boy in a green cardigan, stroking a white lamb',
  'a smiling baby boy in a striped sweater by a stream, holding a paper boat',
  'a smiling baby boy in a hat with bear ears and a scarf, in a hot air balloon basket',
  'a smiling baby boy in white clothes holding a golden feather',
  'a smiling baby boy in a dark blue jacket with stars, holding a glowing star',
  'a smiling baby boy in a hat with bear ears and a quilted vest, walking on a little bridge at night',
  'a smiling baby boy in pajamas with stars, lying in bed and hugging a toy lamb',
]
ANS.forEach((h, i) => { const id = i ? `ans_${i}` : 'ans_cover'; PAGES[id] = P(id, h) })
// «Айдайдың қызықты күні»: a curly-haired little girl (other children on the page stay as they are)
const DAY = [
  'a smiling curly-haired little girl in a dark blue velvet dress with a white lace collar',
  'a smiling curly-haired little girl in cream pajamas, sitting next to her mother',
  'a smiling curly-haired little girl in a dark blue velvet dress with a white collar',
  'a curly-haired little girl in a red dress seen from the side, sitting at a cafe table',
  'a smiling curly-haired little girl in a cream sweater, looking to the side',
  'a smiling curly-haired little girl with a bow in a lilac ballet outfit, looking to the side',
  'a curly-haired little girl in a mustard sweater, looking down at a chess board',
  'a smiling curly-haired little girl in a red pinafore dress, selling flowers',
  'a smiling curly-haired little girl with a pink bow in a pink party dress, looking to the side',
  'a smiling curly-haired little girl with a flower clip in a striped top, painting',
  'a smiling curly-haired little girl with a pink bow in a pink party dress, clapping',
]
DAY.forEach((h, i) => { const id = i ? `day_${i}` : 'day_cover'; PAGES[id] = P(id, h) })

const prompt = (t: Tpl) => t.style === 'line'
  ? `Image 1 is a crop of a black-and-white children's coloring book page (clean black outline drawing on white, no color) showing ${t.hint}. ` +
    `Image 2 is a photo of a real child. Edit image 1: redraw only the child's face so it looks like the child from image 2. ` +
    `Keep the child from image 2 clearly recognizable: face shape, eyes, eyebrows, nose, mouth and smile. ` +
    `Draw the new face as clean black outlines on white, with the same line thickness and the same simple cartoon coloring-book style as image 1. ` +
    `No color, no gray, no shading, no photo texture: pure black lines on white paper, ready to be colored with pencils. ` +
    `Keep everything else in image 1 unchanged: the hair outline, hats, hair accessories, clothes, hands, objects, background, pose, head angle, head size and position, framing. ` +
    `Return the whole image 1 with the same composition, only the face changed. No text.`
  : `Image 1 is a crop of a painted children's storybook illustration showing ${t.hint}. ` +
    `Image 2 is a photo of a real child. Edit image 1: replace only the child's face with the face of the child from image 2. ` +
    `Keep the child from image 2 clearly recognizable: face shape, eyes, eyebrows, nose, mouth, smile, skin tone and hair color. ` +
    `Paint the new face in exactly the same soft painterly illustration style, lighting and colors as image 1, so it looks like part of the original artwork. ` +
    `Keep everything else in image 1 unchanged: the hairstyle shape, crown or hat and hair accessories, clothes, toys, hands, background, pose, head angle, head size and position, framing. ` +
    `Return the whole image 1 with the same composition, only the face changed. No text.`

// ---- whole-figure swap (v2) ----
// 1) a character sheet: the child from the photo drawn in the book's style, with their own hair,
//    head and build (shown to the mom in the preview); 2) every page: the crop around the hero is
//    redrawn with the whole child replaced (head, hair, face, body), clothes and scene kept.
// The server and the app then fit the result back onto the page (src/fit.ts).
const heroHint = (h: string) => h.replace(/curly-haired /g, '').replace(/ (and|with) long wavy hair/g, '').replace(/\s+/g, ' ')

const SHEET = `Image 1 is a photo of a real child. Image 2 is a page from a children's storybook, only for the art style. ` +
  `Create a clean character reference sheet of the child from image 1 drawn in exactly the art style of image 2 ` +
  `(the same soft painterly storybook rendering, colors and lighting). On a plain light cream background show: ` +
  `left, the child standing full body from the front; right, a large head-and-shoulders close-up from the front. ` +
  `Copy the child from image 1 exactly: the same hairstyle, hair length, parting, bangs, hair texture and hair color; ` +
  `the same head shape, face shape, eyes, eyebrows, nose, mouth, ears and skin tone; the same body build and body proportions for the age. ` +
  `Plain white t-shirt and plain grey trousers. Neutral friendly expression. No text, no labels.`

const pagePrompt = (t: Tpl, mirror: boolean) => {
  const hint = heroHint(t.hint)
  const keep = `Keep from image 1 exactly: the pose and gesture, the clothes and shoes, hats, crowns and hair accessories (now on the new hair), ` +
    `the things in the hands, the position and size in the frame, all other people and animals, the lighting and everything around. `
  const mir = mirror ? `Image 1 also shows the child's reflection in a mirror: redraw the reflection as the new child too, matching the pose. ` : ''
  return t.style === 'line'
    ? `Image 1 is a crop of a black-and-white children's coloring book page (clean black outlines on white, no color) showing ${hint}. ` +
      `Image 2 is the character sheet of the new hero. Image 3 is a photo of the same real child. ` +
      `Edit image 1: replace the whole child with the child from images 2 and 3: the same hairstyle, hair length, bangs and hair texture, ` +
      `the same head shape, face, eyes, nose, mouth and ears, and the same body build and proportions. Keep the face clearly recognizable. ` +
      `Remove the original child's hair completely; none of its outlines may remain. ` + keep + mir +
      `Draw the new child as clean black outlines on white with the same line thickness and the same simple coloring-book style as image 1. ` +
      `No color, no gray, no shading. Return the whole image 1 with the same composition and framing. No text.`
    : `Image 1 is a crop of a painted children's storybook page showing ${hint}. ` +
      `Image 2 is the character sheet of the new hero, drawn in this book's style. Image 3 is a photo of the same real child. ` +
      `Edit image 1: replace the whole child with the child from images 2 and 3. Take from image 2 the complete head and hair: ` +
      `the same hairstyle, hair length, bangs, hair texture and hair color, the same head shape, face, eyes, nose, mouth, ears and skin tone, ` +
      `and the same body build and proportions. Use image 3 to keep the face clearly recognizable. ` +
      `Remove the original child's hair completely; none of it may remain. ` + keep + mir +
      `Paint the child in exactly the same soft storybook style as image 1, so it looks like part of the original artwork. ` +
      `Background, furniture and objects stay unchanged. Return the whole image 1 with the same composition and framing. No text.`
}

// Muse Image 2.0 takes no system prompt and tends to keep the book child's head outline, so its
// prompt says very plainly what must come from the new child and what from the page.
const musePrompt = (t: Tpl, mirror: boolean) => {
  const line = t.style === 'line'
  return `There are three images. Image 1 is a crop of a ${line ? 'black-and-white coloring book page (black outlines on white)' : "painted children's storybook page"} showing ${heroHint(t.hint)}. ` +
    `Image 2 is a drawn reference sheet of the NEW child. Image 3 is a photo of the same NEW child. ` +
    `TASK: a full character replacement, not a face swap. Remove the child in image 1 and draw the NEW child from images 2 and 3 in its place. ` +
    `MUST CHANGE, copied only from images 2 and 3, ignoring image 1 completely: the hairstyle, hair length, hair volume, ${line ? '' : 'hair color, '}bangs and hairline; ` +
    `the outline and shape of the head and skull and the head size; the face shape, forehead, cheeks, chin, eyes, eyebrows, nose, mouth and ears${line ? '' : ', skin tone'}; ` +
    `the neck, body build, height and body proportions. ` +
    `Erase the original child's head completely and draw a new head: keep nothing of its silhouette, hair outline, hairline, forehead, cheeks or chin. ` +
    `If the new head has the same outline as the old head, the result is wrong. ` +
    `MUST KEEP from image 1: the pose and gesture, the hands, the clothes and shoes (fitted to the new body), hats, crowns, bows and hair clips (put on the new hair), ` +
    `the things in the hands, the child's place in the picture, all other people and animals, the background, the framing and composition. ` +
    (mirror ? `The reflection in the mirror shows the NEW child too, in the same pose. ` : '') +
    (line
      ? `Draw the new child as clean black outlines on white with the same line thickness as image 1. No color, no gray, no shading. `
      : `Paint the new child in exactly the same soft storybook style, colors and lighting as image 1, so it looks like part of the original artwork. `) +
    `Return the whole picture of image 1 with the same composition. No text.`
}

/**
 * The image model of a whole-figure swap order. Default: marketing-studio/image/sunburst, the
 * "Marketing Studio Image" card on Higgsfield (GPT Image 2.5 Sunburst inside).
 * meta/muse-image-2.0/edit (Muse Image 2.0 Edit) takes only prompt, image_urls, resolution and aspect_ratio.
 */
async function generate(env: Env, body: Record<string, unknown>, model?: string) {
  const path = model || env.MODEL || 'marketing-studio/image/sunburst'
  if (path.startsWith('fal/')) return falSubmit(env, path.slice(4), body)
  const base = path.startsWith('meta/') ? { resolution: '1k' } : { resolution: '1k', quality: env.QUALITY || 'high', enhance_prompt: false }
  const r = await hf(env, '/' + path, {
    method: 'POST', body: JSON.stringify({ ...base, ...body }), headers: { 'Hf-Expires-After': EXPIRES },
  })
  const txt = await r.text()
  if (!r.ok) throw new Error(`submit ${r.status}: ${txt.slice(0, 300)}`)
  return (JSON.parse(txt) as { request_id: string }).request_id
}

/** The character sheet; `styleFace` is a painted page of the book, used only for the style. */
export function submitSheet(env: Env, photoUrl: string, styleFace: string, model?: string) {
  return generate(env, { prompt: SHEET, image_urls: [photoUrl, new URL(`hz/${styleFace}.jpg?v=${HZ_V}`, env.SITE).toString()], aspect_ratio: '4:3' }, model)
}

export function submitPage(env: Env, face: string, photoUrl: string, sheetUrl: string, model?: string) {
  const h = HEROES[face]
  return generate(env, {
    prompt: (model || '').startsWith('meta/muse') ? musePrompt(PAGES[face], !!h.mirror) : pagePrompt(PAGES[face], !!h.mirror),
    image_urls: [new URL(`hz/${face}.jpg?v=${HZ_V}`, env.SITE).toString(), sheetUrl, photoUrl],
    aspect_ratio: h.ar,
  }, model)
}
export const isPainted = (face: string) => PAGES[face]?.style === 'paint'

export const hf = (env: Env, path: string, init: RequestInit = {}) =>
  fetch(API + path, { ...init, headers: { Authorization: `Key ${env.HF_KEY}`, 'Content-Type': 'application/json', ...(init.headers || {}) } })

export async function uploadPhoto(env: Env, file: File) {
  const r = await hf(env, '/files/generate-upload-url', { method: 'POST', body: JSON.stringify({ content_type: file.type }) })
  if (!r.ok) throw new Error(`upload-url ${r.status}`)
  const u = (await r.json()) as { public_url: string; upload_url: string; upload_headers?: Record<string, string> }
  const put = await fetch(u.upload_url, { method: 'PUT', headers: u.upload_headers || { 'Content-Type': file.type }, body: await file.arrayBuffer() })
  if (!put.ok) throw new Error(`upload ${put.status}`)
  return u.public_url
}

export async function submit(env: Env, page: string, photoUrl: string) {
  const tpl = PAGES[page]
  const body = {
    prompt: prompt(tpl),
    image_urls: [new URL(tpl.file, env.SITE).toString(), photoUrl],
    aspect_ratio: '1:1',
    resolution: '1k',
    quality: env.QUALITY || 'high',
    enhance_prompt: false,
  }
  const r = await hf(env, '/' + (env.MODEL || 'marketing-studio/image/sunburst'), {
    method: 'POST', body: JSON.stringify(body), headers: { 'Hf-Expires-After': EXPIRES },
  })
  const txt = await r.text()
  if (!r.ok) throw new Error(`submit ${r.status}: ${txt.slice(0, 300)}`)
  return (JSON.parse(txt) as { request_id: string }).request_id
}

// ---- fal.ai (Nano Banana 3: not in the Higgsfield API) ----
// A fal job id is stored as 'f' + the fal request id, so the status and /img routes can tell them apart.
const FAL_SYSTEM = `You personalize children's storybooks. You get a crop of a book page and pictures of a real child. ` +
  `Redraw the book's child so that it becomes the real child: everything that makes a person recognizable comes only from the child's pictures: ` +
  `the hairstyle, hair length, hair color, hair texture, bangs and parting; the head shape and head size; the face shape, eyes, eyebrows, nose, mouth, ears and skin tone; ` +
  `the body build and proportions for the age. Nothing of the original child's hair, hairline, head outline or face may remain. ` +
  `From the book page keep only: the pose, gesture and hands, the clothes and shoes, hats, crowns, bows and other accessories (put on the new hair), ` +
  `the things in the hands, the framing, the child's position and size, the background, all other people and animals, ` +
  `and exactly the page's art style, line work, colors and lighting. Return the whole picture with the same framing. No text, no borders.`
const FAL_APP = 'google/nano-banana-3'

async function falSubmit(env: Env, path: string, body: Record<string, unknown>) {
  if (!env.FAL_KEY) throw new Error('submit 500: FAL_KEY is not set')
  const ar = body.aspect_ratio as string | undefined
  const r = await fetch(`https://queue.fal.run/${path}`, {
    method: 'POST',
    headers: { Authorization: `Key ${env.FAL_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: body.prompt, image_urls: body.image_urls, ...(ar ? { aspect_ratio: ar } : {}), resolution: '1K', output_format: 'png', num_images: 1, system_prompt: FAL_SYSTEM }),
  })
  const txt = await r.text()
  if (!r.ok) throw new Error(`submit ${r.status}: ${txt.slice(0, 300)}`)
  return 'f' + (JSON.parse(txt) as { request_id: string }).request_id
}

async function falStatus(env: Env, id: string): Promise<StatusRes> {
  const base = `https://queue.fal.run/${FAL_APP}/requests/${id}`
  const h = { Authorization: `Key ${env.FAL_KEY}` }
  const s = await fetch(`${base}/status`, { headers: h })
  if (!s.ok) throw new Error(`status ${s.status}`)
  const st = (await s.json()) as { status: string }
  if (st.status !== 'COMPLETED') return { status: st.status === 'IN_QUEUE' ? 'queued' : 'in_progress' }
  const r = await fetch(base, { headers: h })
  const txt = await r.text()
  if (!r.ok) return { status: /safety|nsfw|content/i.test(txt) ? 'nsfw' : 'failed', errors: [txt.slice(0, 200)] }
  const out = JSON.parse(txt) as { images?: { url: string }[] }
  return out.images?.[0]?.url ? { status: 'completed', images: out.images } : { status: 'failed' }
}

export const isJob = (id: string) => /^f?[0-9a-f-]{36}$/i.test(id)

export type StatusRes = { status: string; images?: { url: string }[]; error?: string; errors?: unknown[] }
/** Why a request ended without a picture, in the provider's words (kept in the order for the owners, never shown to customers). */
export const why = (st: StatusRes) => st.status === 'nsfw' ? 'nsfw' : String(st.error || st.errors?.[0] || st.status).slice(0, 120)
export async function status(env: Env, id: string) {
  if (id.length === 37 && id[0] === 'f') return falStatus(env, id.slice(1))
  const r = await hf(env, `/requests/${id}/status`)
  if (!r.ok) throw new Error(`status ${r.status}`)
  return (await r.json()) as StatusRes
}

