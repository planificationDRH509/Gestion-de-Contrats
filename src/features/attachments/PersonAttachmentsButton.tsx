import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/auth';
import { remoteAttachments, type AttachmentPerson } from './attachmentsRepository';
import { personAttachmentsQuery } from './attachmentsQuery';
import './attachments.css';

type VisibilityListener = (visible: boolean) => void;
const scrollRoots = new Map<Element | null, {
  observer: IntersectionObserver;
  listeners: Map<Element, VisibilityListener>;
}>();

// A long list only needs one visibility check per scroll root.
function observeButton(node: HTMLButtonElement, listener: VisibilityListener) {
  const root = node.closest('.main');
  let group = scrollRoots.get(root);
  if (!group) {
    const listeners = new Map<Element, VisibilityListener>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting);
    }, { root, rootMargin: '320px 0px' });
    group = { observer, listeners };
    scrollRoots.set(root, group);
  }
  const { observer, listeners } = group;
  listeners.set(node, listener);
  observer.observe(node);
  return () => {
    listeners.delete(node);
    observer.unobserve(node);
    if (!listeners.size) {
      observer.disconnect();
      scrollRoots.delete(root);
    }
  };
}

export function PersonAttachmentsButton({person, onClick, className = '', showTooltip = true}: {person: AttachmentPerson; onClick: () => void; className?: string; showTooltip?: boolean}) {
  const {user} = useAuth();
  const button = useRef<HTMLButtonElement>(null);
  const [nearView, setNearView] = useState(() => !remoteAttachments || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const node = button.current;
    if (!remoteAttachments || !node || typeof IntersectionObserver === 'undefined') return;
    // Preload just ahead of the scroll position, including after a manual refresh.
    return observeButton(node, setNearView);
  }, []);
  const options = personAttachmentsQuery(user, person);
  const {data} = useQuery({...options, enabled: options.enabled && nearView});
  const hasAttachments = !!data?.length;

  return <button ref={button} type="button"
    className={`icon-btn person-attachments-trigger ${className}${hasAttachments ? ' has-attachments' : ''}`}
    aria-label="Pièces jointes" title={showTooltip ? "Pièces jointes" : undefined} onClick={onClick}>
    <span className="material-symbols-rounded">attach_file</span>
  </button>;
}
