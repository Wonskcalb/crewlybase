/** Bottom sheet on small screens, sticky column from lg up — CSS only, one markup. */
export default function PanelShell({ children, open, onClose }: {
  children: React.ReactNode
  open: boolean
  onClose: () => void
}) {
  return (
    <aside
      className={`fixed inset-x-0 bottom-0 z-40 max-h-[75vh] overflow-y-auto bg-white border-t border-gray-200 rounded-t-2xl shadow-2xl p-5 lg:static lg:z-auto lg:w-96 lg:shrink-0 lg:max-h-[calc(100vh-9rem)] lg:rounded-2xl lg:border lg:shadow-none lg:sticky lg:top-0 ${
        open ? '' : 'hidden lg:block'
      }`}
    >
      <button
        onClick={onClose}
        className="lg:hidden absolute top-3 right-4 text-gray-400 hover:text-gray-700 text-lg leading-none"
        aria-label="Close"
      >
        ✕
      </button>
      {children}
    </aside>
  )
}
