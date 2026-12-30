import { useState } from 'react'

type AteSheetProps = {
  onSave: (amount?: string) => void
  onCancel?: () => void
}

export function AteSheet({ onSave, onCancel }: AteSheetProps) {
  const [amount, setAmount] = useState('')

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const trimmedAmount = amount.trim()
        onSave(trimmedAmount === '' ? undefined : trimmedAmount)
      }}
    >
      <label htmlFor="ate-amount">Amount</label>
      <input
        id="ate-amount"
        name="amount"
        type="text"
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
      />
      <button type="button" onClick={onCancel}>
        Cancel
      </button>
      <button type="submit">Save</button>
    </form>
  )
}

export default AteSheet
