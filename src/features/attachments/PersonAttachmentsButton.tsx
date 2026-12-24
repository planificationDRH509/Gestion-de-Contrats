import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/auth';
import { remoteAttachments, type AttachmentPerson } from './attachmentsRepository';
import { personAttachmentsQuery } from './attachmentsQuery';
import './attachments.css';

export function PersonAttachmentsButton({person, onClick, className = '', showTooltip = true}: {person: AttachmentPerson; onClick: () => void; className?: string; showTooltip?: boolean}) {
  const {user} = useAuth();
  const button = useRef<HTMLButtonElement>(null);
  const [nearView, setNearView] = useState(() => !remoteAttachments || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const node = button.current;
    if (!remoteAttachments || !node || typeof IntersectionObserver === 'undefined') return;
    // Preload just ahead of the scroll position, including after a manual refresh.
    const observer = new IntersectionObserver(entries => {
      setNearView(entries[entries.length - 1].isIntersecting);
    }, { root: node.closest('.main'), rootMargin: '320px 0px' });
    observer.observe(node);
    return () => observer.disconnect();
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
