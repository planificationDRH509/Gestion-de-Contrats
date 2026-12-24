import { useState, useRef, useEffect } from 'react';
import { POST_IT_MAX_LENGTH } from '../../data/repositories/TagRepository';
import { Tag, useTags, useCreateTag } from './tagsApi';
import { TagBadge } from './TagBadge';
import { Loader2, StickyNote } from 'lucide-react';

interface TagSelectorProps {
  workspaceId: string;
  selectedTags: Tag[];
  onAssignTag: (tag: Tag) => void;
  onRemoveTag: (tagId: string) => void;
  disabled?: boolean;
}

export function TagSelector({ workspaceId, selectedTags, onAssignTag, onRemoveTag, disabled }: TagSelectorProps) {
  const { data: availableTags, isLoading: isLoadingTags } = useTags(workspaceId);
  const createTag = useCreateTag();
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const unselectedTags = (availableTags || []).filter(
    (tag) => !selectedTags.find((st) => st.id === tag.id)
  );

  const filteredTags = unselectedTags.filter((tag) =>
    tag.name.toLowerCase().includes(search.toLowerCase())
  );

  const handleCreate = async () => {
    if (!workspaceId || !search.trim()) return;
    try {
      const newTag = await createTag.mutateAsync({ workspaceId, name: search.trim() });
      onAssignTag(newTag);
      setSearch('');
      setIsOpen(false);
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className="contract-tag-selector" ref={wrapperRef}>
      {selectedTags.length > 0 ? (
        <div className="contract-tag-selector-selected">
          {selectedTags.map((tag) => (
            <TagBadge
              key={tag.id}
              tag={tag}
              onRemove={disabled ? undefined : onRemoveTag}
            />
          ))}
        </div>
      ) : null}
      
      {!disabled && workspaceId && (
        <div className="contract-tag-selector-control">
          <StickyNote size={17} aria-hidden="true" />
          <input
            type="text"
            placeholder="Ajouter un Post-it…"
            aria-label="Ajouter un Post-it"
            maxLength={POST_IT_MAX_LENGTH}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setIsOpen(true);
            }}
            onFocus={() => setIsOpen(true)}
            className="contract-tag-selector-input"
          />
          {isOpen && (
            <div className="contract-tag-selector-menu">
              {isLoadingTags ? (
                <Loader2 size={16} aria-hidden="true" />
              ) : (
                <>
                  {filteredTags.map((tag) => (
                    <button
                      key={tag.id}
                      type="button"
                      className="search-options-enter"
                      onClick={(e) => {
                        e.preventDefault();
                        onAssignTag(tag);
                        setSearch('');
                        setIsOpen(false);
                      }}
                    >
                      <TagBadge tag={tag} />
                    </button>
                  ))}
                  {search.trim() && filteredTags.length === 0 && (
                    <button
                      type="button"
                      className="search-options-enter contract-tag-create"
                      onClick={(e) => {
                        e.preventDefault();
                        handleCreate();
                      }}
                      disabled={createTag.isPending}
                    >
                      {createTag.isPending ? (
                        <Loader2 size={16} aria-hidden="true" />
                      ) : (
                        <StickyNote size={16} aria-hidden="true" />
                      )}
                      Créer le Post-it « {search.trim()} »
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
