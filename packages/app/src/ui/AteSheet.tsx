import { useState } from 'react'

type AteSheetProps = {
  onSave: (amount?: string) => void
}

export function AteSheet({ onSave }: AteSheetProps) {
  const [amount, setAmount] = useState('')

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onSave(amount === '' ? undefined : amount)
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
      <button type="submit">Save</button>
    </form>
  )
}

export default AteSheet
