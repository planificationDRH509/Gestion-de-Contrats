import { memo, useLayoutEffect, useRef } from "react";

export const ContractTemplateBody = memo(function ContractTemplateBody({ html }: { html: string }) {
  const root = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const signatures = root.current?.querySelector<HTMLElement>('[data-contract-layout="service-2026"] .contract-signatures');
    const line = signatures?.querySelector<HTMLElement>(":scope > div:last-child > p:first-child");
    const name = line?.querySelector<HTMLElement>("strong");
    if (!signatures || !line || !name) return;

    const text = document.createRange();
    text.selectNodeContents(name);
    const fitName = () => {
      name.style.removeProperty("font-size");
      const available = line.getBoundingClientRect().width;
      if (available === 0) return;
      const natural = text.getBoundingClientRect().width;
      if (natural > available) {
        name.style.fontSize = `${(available - 1) / natural * 100}%`;
      }
    };

    fitName();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(fitName);
    observer?.observe(signatures);
    document.fonts?.addEventListener("loadingdone", fitName);
    window.addEventListener("beforeprint", fitName);
    return () => {
      observer?.disconnect();
      document.fonts?.removeEventListener("loadingdone", fitName);
      window.removeEventListener("beforeprint", fitName);
    };
  }, [html]);

  return <div ref={root} dangerouslySetInnerHTML={{ __html: html }} />;
});
