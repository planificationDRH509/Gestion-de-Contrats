import { Tag } from './tagsApi';
import { Hash, X } from 'lucide-react';

interface TagBadgeProps {
  tag: Tag;
  onFilter?: (tagId: string) => void;
  onRemove?: (tagId: string) => void;
  disabled?: boolean;
  className?: string;
  showTooltip?: boolean;
}

export function TagBadge({ tag, onFilter, onRemove, disabled, className = '', showTooltip = true }: TagBadgeProps) {
  return (
    <span
      className={`badge ${className}`}
      style={{
        backgroundColor: `color-mix(in srgb, ${tag.color} 20%, transparent)`,
        color: tag.color,
        borderColor: `color-mix(in srgb, ${tag.color} 40%, transparent)`,
        fontSize: "11px",
        padding: "2px 8px",
        fontWeight: 500,
        lineHeight: "1",
        display: "inline-flex",
        alignItems: "center",
        gap: "4px"
      }}
    >
      <Hash size={14} aria-hidden="true" />
      {onFilter ? (
        <button type="button" className="hashtag-filter" aria-label={`Filtrer par hashtag ${tag.name}`}
          onClick={() => onFilter(tag.id)}>
          {tag.name}
        </button>
      ) : tag.name}
      {onRemove && (
        <button
          type="button"
          disabled={disabled}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onRemove(tag.id);
          }}
          className="hashtag-remove hover:bg-black/10 rounded-full p-0.5 transition-colors focus:outline-none"
          aria-label={`Retirer ${tag.name}`}
          title={showTooltip ? `Retirer ${tag.name}` : undefined}
          style={{ display: "flex", alignItems: "center", justifyContent: "center" }}
        >
          <X className="w-3 h-3" aria-hidden="true" />
        </button>
      )}
    </span>
  );
}
