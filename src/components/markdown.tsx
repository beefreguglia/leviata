import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

/** `images={false}`: não carrega imagens (texto da IA não pode fazer o navegador chamar um site de fora). */
export function Markdown({ children, className, images = true }: { children: string; className?: string; images?: boolean }) {
  return (
    <div className={cn("prose-leviata text-base", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} disallowedElements={images ? undefined : ["img"]}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
