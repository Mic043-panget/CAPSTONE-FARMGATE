export function downloadReceipt(element: HTMLElement, filename: string): void {
    const safeFilename = filename.replace(/[\\/:*?"<>|]+/g, '_');
    const copy = element.cloneNode(true) as HTMLElement;
    const sourceElements = [element, ...Array.from(element.querySelectorAll<HTMLElement>('*'))];
    const copyElements = [copy, ...Array.from(copy.querySelectorAll<HTMLElement>('*'))];

    sourceElements.forEach((source, index) => {
        const computed = window.getComputedStyle(source);
        for (let propertyIndex = 0; propertyIndex < computed.length; propertyIndex += 1) {
            const property = computed.item(propertyIndex);
            copyElements[index].style.setProperty(property, computed.getPropertyValue(property), computed.getPropertyPriority(property));
        }
    });

    copy.querySelectorAll('.receipt-print-exclude, .buyer-order-receipt-actions, .buyer-order-receipt-close, .seller-receipt-screen-action')
        .forEach((item) => item.remove());
    copy.style.setProperty('box-shadow', 'none');
    copy.style.setProperty('max-height', 'none');
    copy.style.setProperty('max-width', 'none');
    copy.style.setProperty('overflow', 'visible');
    copy.style.setProperty('position', 'static');
    copy.style.setProperty('width', '100%');

    const title = safeFilename.replace(/\.html$/i, '').replace(/[&<>"]/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
    })[character] ?? character);
    const documentHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>@page{size:A4 portrait;margin:14mm}body{background:#fff;color:#183b32;font-family:Arial,sans-serif;margin:0;padding:0}</style></head><body>${copy.outerHTML}</body></html>`;
    const url = URL.createObjectURL(new Blob([documentHtml], { type: 'text/html;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = safeFilename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
