import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** What an agent wrote, as Markdown. */
export const AgentText = ({
  text,
  title,
}: {
  text: string;
  title?: string;
}) => (
  <div className="markdown" title={title}>
    <Markdown
      remarkPlugins={[remarkGfm]}
      components={{
        a: ({ href, children }) => (
          <a href={href} title={href} target="_blank" rel="noreferrer">
            {children}
          </a>
        ),
        // A picture's address can carry private text out, so none load.
        img: ({ alt }) => <span>{alt}</span>,
      }}
    >
      {text}
    </Markdown>
  </div>
);
