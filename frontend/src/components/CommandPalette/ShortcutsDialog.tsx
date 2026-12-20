import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { DESTINATIONS } from './navigation';
import { modKey, usePalette } from './paletteStore';
import { Shortcut } from './CommandPalette';

const Row = ({ label, keys }: { label: string; keys: string[] }) => (
  <div className="flex items-center justify-between gap-4 py-1.5 text-sm">
    <span className="text-foreground">{label}</span>
    <Shortcut keys={keys} className="flex" />
  </div>
);

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section>
    <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70">{title}</h3>
    <div className="divide-y divide-border/60">{children}</div>
  </section>
);

/** Every keyboard shortcut in one place. Opened with "?" or from the command menu. */
export const ShortcutsDialog = () => {
  const open = usePalette((state) => state.shortcutsOpen);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => usePalette.setState({ shortcutsOpen: next })}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-[60] max-h-[85dvh] w-[calc(100%-1.5rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-border bg-popover p-6 text-popover-foreground shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95">
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <DialogPrimitive.Title className="text-lg font-semibold">Keyboard shortcuts</DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-1 text-sm text-muted-foreground">
                They work anywhere except while you are typing in a field.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close
              className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>

          <div className="grid gap-6 sm:grid-cols-2">
            <div className="space-y-6">
              <Section title="Anywhere">
                <Row label="Command menu" keys={[modKey, 'K']} />
                <Row label="Search and commands" keys={['/']} />
                <Row label="New task" keys={['N']} />
                <Row label="Focus mode" keys={['F']} />
                <Row label="This list" keys={['?']} />
              </Section>
              <Section title="On the Timer page">
                <Row label="Start or stop" keys={['Space']} />
                <Row label="Stop and save" keys={['S']} />
                <Row label="Add time you forgot" keys={['A']} />
                <Row label="Rename what you are tracking" keys={['E']} />
                <Row label="Previous or next day" keys={['←', '→']} />
                <Row label="Back to today" keys={['T']} />
              </Section>
            </div>
            <div className="space-y-6">
              <Section title="Go to">
                {DESTINATIONS.filter((destination) => destination.key).map((destination) => (
                  <Row key={destination.to} label={destination.label} keys={['G', destination.key!.toUpperCase()]} />
                ))}
              </Section>
              <Section title="On the Dashboard">
                <Row label="Add time" keys={['A']} />
                <Row label="Day, week, month, list" keys={['D', 'W', 'M', 'L']} />
                <Row label="Previous or next" keys={['←', '→']} />
                <Row label="Back to today" keys={['T']} />
                <Row label="Find entries" keys={['S']} />
              </Section>
              <Section title="While adding time">
                <Row label="Save" keys={[modKey, '↵']} />
                <Row label="Save and add the next" keys={['⇧', modKey, '↵']} />
                <Row label="Project, tag, priority, goal" keys={['@', '#', '!', '+']} />
              </Section>
              <Section title="Reports, Clients, Invoices">
                <Row label="Previous or next period" keys={['←', '→']} />
              </Section>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};

export default ShortcutsDialog;
