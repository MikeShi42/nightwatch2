import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** The words and tables of a page. */
export const Words = ({ text }: { text: string }) => (
  <div className="words">
    <Markdown
      remarkPlugins={[remarkGfm]}
      components={{
        // Pressing a link would only blank the frame. The app has the links.
        a: ({ children }) => <span>{children}</span>,
        img: ({ alt }) => <span>{alt}</span>,
      }}
    >
      {text}
    </Markdown>
  </div>
);
