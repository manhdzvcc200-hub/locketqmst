import { CAPTION_LIBRARY } from './caption-library.js';

const assetPath = value => typeof value === 'string' && /^\/(?:assets|api\/photobooth-library\/image)\/(?:optimized|thumbnails)\/[a-z0-9_.-]+\.(?:png|jpe?g|webp)$/i.test(value) ? value : '';
const cleanText = (value, max = 200) => typeof value === 'string' ? value.trim().slice(0, max) : '';
export const foldCatalogText = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLocaleLowerCase('vi-VN');

export function bundledCaptionCatalog(items = CAPTION_LIBRARY) {
  return items.map(item => ({ id:item.id, name:item.text.slice(0, 80), text:item.text, category:item.group,
    emoji:item.emoji || '', style:item.style || 'pill', backgroundStart:item.backgroundStart, backgroundEnd:item.backgroundEnd,
    textColor:item.textColor, featured:false, enabled:true }));
}

export function bundledFrameCatalog(value, kind) {
  if (!['regular', 'booth'].includes(kind) || !Array.isArray(value?.frames)) throw new Error('Danh mục khung chưa đúng định dạng.');
  const seen = new Set();
  return value.frames.slice(0, 1000).flatMap(item => {
    const imageUrl = assetPath(item?.localImageUrl || item?.imageUrl), name = cleanText(item?.name);
    const sourceId = cleanText(item?.id, 120), catalogKey = sourceId ? kind + ':' + sourceId : imageUrl;
    if (!imageUrl || !name || seen.has(catalogKey)) return [];
    seen.add(catalogKey);
    return [{ id:catalogKey, name, kind, imageUrl, thumbnailUrl:assetPath(item.thumbnailUrl) || imageUrl,
      category:cleanText(item.category, 80), photoCount:kind === 'regular' ? 1 : Number(item.photoCount) || item.windows?.length || 0,
      width:Number(item.width) || 0, height:Number(item.height) || 0, fileName:imageUrl.split('/').at(-1) }];
  });
}

export async function loadBundledFrameCatalog(fetchImpl = fetch) {
  const sources = [['regular', '/frame-library.json'], ['booth', '/photobooth-library.json']];
  const results = await Promise.allSettled(sources.map(async ([kind, url]) => {
    const response = await fetchImpl(url, { credentials:'same-origin', cache:'no-cache', signal:AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error('Chưa tải được danh mục khung.');
    return bundledFrameCatalog(await response.json(), kind);
  }));
  return { frames:results.flatMap(result => result.status === 'fulfilled' ? result.value : []),
    errors:results.flatMap((result, index) => result.status === 'rejected' ? [sources[index][0]] : []) };
}

export function filterCatalog(items, { query = '', category = '', kind = '' } = {}) {
  const search = foldCatalogText(query.trim());
  return items.filter(item => (!category || item.category === category) && (!kind || item.kind === kind)
    && (!search || foldCatalogText([item.name, item.text, item.category].filter(Boolean).join(' ')).includes(search)));
}
