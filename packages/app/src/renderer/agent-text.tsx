import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** What an agent wrote, as Markdown. */
export const AgentText = ({
  text,
  title,
  entryId,
  className = 'markdown',
  links = true,
}: {
  text: string;
  title?: string;
  /** Marks where a found message is. */
  entryId?: string;
  className?: string;
  /** Off where the text is only a look at something. */
  links?: boolean;
}) => (
  <div className={className} title={title} data-entry={entryId}>
    <Markdown
      // Agents write ~ for “about”, and two of them would strike out a line.
      remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
      components={{
        a: ({ href, children }) =>
          links ? (
            <a href={href} title={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ) : (
            <span>{children}</span>
          ),
        // A picture's address can carry private text out, so none load.
        img: ({ alt }) => <span>{alt}</span>,
      }}
    >
      {text}
    </Markdown>
  </div>
);
