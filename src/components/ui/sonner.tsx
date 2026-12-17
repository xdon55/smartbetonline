import { Toaster as Sonner } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      position="top-center"
      offset={{ top: 64 }}
      mobileOffset={{ top: 64 }}
      closeButton
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast !pr-10 group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
          description: "group-[.toast]:text-muted-foreground",
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
          closeButton:
            "!left-auto !right-2 !top-1/2 !-translate-y-1/2 !transform-none !h-6 !w-6 !rounded-md !border-0 !bg-transparent !text-current opacity-70 transition-opacity hover:opacity-100 hover:!bg-black/10",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
