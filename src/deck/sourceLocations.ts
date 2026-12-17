import { parse, type DefaultTreeAdapterTypes } from 'parse5'

type SourceElement = DefaultTreeAdapterTypes.Element

export function sourceLocations(source: string, doc: Document): Map<Element, SourceElement> {
  const parsed = parse(source, { sourceCodeLocationInfo: true })
  const sourceElements: SourceElement[] = []
  function visit(node: DefaultTreeAdapterTypes.Node) {
    if ('tagName' in node) sourceElements.push(node)
    if ('childNodes' in node) node.childNodes.forEach(visit)
  }
  visit(parsed)
  const result = new Map<Element, SourceElement>()
  const elements = Array.from(doc.querySelectorAll('*'))
  // DOMParser and parse5 use the same HTML tree construction rules. If a parser
  // difference ever occurs, omit line numbers instead of reporting a wrong one.
  if (elements.length !== sourceElements.length || elements.some((el, i) => el.localName !== sourceElements[i].tagName)) return result
  elements.forEach((el, i) => result.set(el, sourceElements[i]))
  return result
}

export function describeElement(element?: Element | null): string {
  if (!element) return 'HTML文書'
  const id = element.getAttribute('data-slide') ?? element.getAttribute('data-editable')
  const attribute = element.hasAttribute('data-slide') ? 'data-slide' : 'data-editable'
  const own = `<${element.localName}${id !== null ? ` ${attribute}="${id}"` : ''}>`
  const slide = element.closest('section[data-slide]')
  return slide && slide !== element ? `<section data-slide="${slide.getAttribute('data-slide')}"> 内の ${own}` : own
}

export function positionFor(locations: Map<Element, SourceElement>, element?: Element | null, attribute?: string) {
  if (!element) return {}
  const location = locations.get(element)?.sourceCodeLocation
  const point = attribute ? location?.attrs?.[attribute.toLowerCase()] : location?.startTag ?? location
  return point ? { line: point.startLine, column: point.startCol } : {}
}
