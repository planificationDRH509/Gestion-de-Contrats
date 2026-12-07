import type { ContractTemplate } from '../../lib/drafts';

/** Keep styles embedded in a draft from affecting other drafts in a print batch. */
export function extractDraftStyles(template: ContractTemplate): ContractTemplate {
  const styles = [template.css];
  const html = template.html.replace(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi, (_tag, css: string) => {
    styles.push(css);
    return '';
  });
  return { html, css: styles.join('\n') };
}
