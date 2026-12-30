import { useState } from 'react'

type AteSheetProps = {
  onSave: (amount?: string) => void
  onCancel?: () => void
}

export function AteSheet({ onSave, onCancel }: AteSheetProps) {
  const [amount, setAmount] = useState('')

  return (
    <form
      className="grid gap-3 rounded-2xl bg-honey/40 p-4"
      onSubmit={(event) => {
        event.preventDefault()
        const trimmedAmount = amount.trim()
        onSave(trimmedAmount === '' ? undefined : trimmedAmount)
      }}
    >
      <label htmlFor="ate-amount" className="text-sm font-semibold text-ink">
        Amount
      </label>
      <input
        id="ate-amount"
        name="amount"
        type="text"
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        className="rounded-xl border border-ink/30 bg-white px-3 py-2"
      />
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          className="rounded-xl px-3 py-2 text-sm text-ink underline"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button type="submit" className="rounded-xl bg-honey px-3 py-2 font-bold text-ink-strong">
          Save
        </button>
      </div>
    </form>
  )
}

export default AteSheet
