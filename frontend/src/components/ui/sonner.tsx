import { Toaster as Sonner, ToasterProps } from "sonner"

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="light"
      className="toaster group"
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--foreground)",
          "--normal-border": "var(--border)",
          "--success-bg": "var(--pill-resolved-bg)",
          "--success-text": "var(--pill-resolved)",
          "--success-border": "var(--pill-resolved-bg)",
          "--error-bg": "var(--pill-overdue-bg)",
          "--error-text": "var(--pill-overdue)",
          "--error-border": "var(--pill-overdue-bg)",
          "--font-weight": "500",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          description: 'text-gray-900 dark:text-gray-100 font-medium',
          toast: 'group toast pointer-events-auto! group-[.toaster]:shadow-lg',
          success: 'bg-[--success-bg] text-[--success-text] border-[--success-border]',
          error: 'bg-[--error-bg] text-[--error-text] border-[--error-border]'
        }
      }}
      {...props}
    />
  )
}

export { Toaster }
