import type { CSSProperties } from 'react';
import { X } from 'lucide-react';
import { POST_IT_MAX_LENGTH } from '../../data/repositories/TagRepository';
import type { Tag } from './tagsApi';

interface TagBadgeProps {
  tag: Tag;
  onFilter?: (tagId: string) => void;
  onRemove?: (tagId: string) => void;
  disabled?: boolean;
  showTooltip?: boolean;
}

export function TagBadge({ tag, onFilter, onRemove, disabled, showTooltip = true }: TagBadgeProps) {
  return (
    <span className="post-it" data-long={tag.name.length > POST_IT_MAX_LENGTH || undefined}
      style={{ '--paper-color': tag.color } as CSSProperties}>
      {onFilter ? (
        <button type="button" className="post-it-filter" aria-label={`Filtrer par Post-it ${tag.name}`}
          onClick={() => onFilter(tag.id)}>
          {tag.name}
        </button>
      ) : <span>{tag.name}</span>}
      {onRemove && (
        <button
          type="button"
          disabled={disabled}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onRemove(tag.id);
          }}
          className="post-it-remove"
          aria-label={`Retirer ${tag.name}`}
          title={showTooltip ? `Retirer ${tag.name}` : undefined}
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </span>
  );
}
