const imageAttributes = ['src', 'alt', 'style', 'data-image-crop-original', 'data-image-crop', 'data-image-crop-style'] as const

function images(doc: Document): Map<string, Element> {
  return new Map(Array.from(doc.querySelectorAll('img[data-editable-image]')).map((image) => [image.getAttribute('data-editable-image') ?? '', image]))
}

// Keep scripts and authored event handlers in a JS deck while transferring only
// X3 image attributes from its validated, script-free editing document.
export function mergeImageSource(runtimeSource: string, baseSource: string, editedSource: string): string {
  const base = new DOMParser().parseFromString(baseSource, 'text/html')
  const edited = new DOMParser().parseFromString(editedSource, 'text/html')
  const runtime = new DOMParser().parseFromString(runtimeSource, 'text/html')
  const baseImages = images(base)
  const editedImages = images(edited)
  const runtimeImages = images(runtime)
  if (baseImages.size !== editedImages.size || baseImages.size !== runtimeImages.size) throw new Error('JS資料では画像以外の構造変更を保存できません。')
  for (const [id, target] of editedImages) {
    const original = baseImages.get(id)
    const output = runtimeImages.get(id)
    if (!original || !output) throw new Error('JS資料では画像以外の構造変更を保存できません。')
    for (const attribute of imageAttributes) {
      const value = target.getAttribute(attribute)
      const baseValue = original.getAttribute(attribute)
      if (baseValue === null) target.removeAttribute(attribute)
      else target.setAttribute(attribute, baseValue)
      if (value === null) output.removeAttribute(attribute)
      else output.setAttribute(attribute, value)
    }
  }
  if (edited.documentElement.outerHTML !== base.documentElement.outerHTML) throw new Error('JS資料では画像以外の構造変更を保存できません。')
  return `<!DOCTYPE html>\n${runtime.documentElement.outerHTML}`
}
