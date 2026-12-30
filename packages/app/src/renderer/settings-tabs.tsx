import { Button } from '@nightwatch/components';

export function SettingsTabs<T extends string>({
  id,
  label,
  pages,
  selected,
  onSelect,
  nested = false,
}: {
  id: string;
  label: string;
  pages: readonly T[];
  selected: T;
  onSelect: (page: T) => void;
  nested?: boolean;
}) {
  return (
    <div
      className={nested ? 'tabs subtabs' : 'tabs settings-controls'}
      role="tablist"
      aria-label={label}
    >
      {pages.map((page, index) => (
        <Button
          key={page}
          id={`${id}-${page}-tab`}
          role="tab"
          aria-controls={`${id}-${page}-panel`}
          aria-selected={selected === page}
          tabIndex={selected === page ? 0 : -1}
          onClick={() => onSelect(page)}
          onKeyDown={event => {
            const last = pages.length - 1;
            let next: number;
            switch (event.key) {
              case 'ArrowLeft':
                next = index === 0 ? last : index - 1;
                break;
              case 'ArrowRight':
                next = index === last ? 0 : index + 1;
                break;
              case 'Home':
                next = 0;
                break;
              case 'End':
                next = last;
                break;
              default:
                return;
            }
            event.preventDefault();
            const target = pages[next];
            if (target === undefined) return;
            document.getElementById(`${id}-${target}-tab`)?.focus();
            onSelect(target);
          }}
        >
          {page.charAt(0).toUpperCase() + page.slice(1)}
        </Button>
      ))}
    </div>
  );
}
