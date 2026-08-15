interface Props {
  diff: string
}

export default function DiffView({ diff }: Props) {
  const lines = diff.split('\n')
  return (
    <div className="diff-view">
      {lines.map((line, i) => {
        let cls = 'diff-line'
        if (line.startsWith('+++') || line.startsWith('---')) cls += ' diff-file'
        else if (line.startsWith('@@')) cls += ' diff-hunk'
        else if (line.startsWith('+')) cls += ' diff-add'
        else if (line.startsWith('-')) cls += ' diff-del'
        return (
          <div key={i} className={cls}>
            <span className="diff-num">{i + 1}</span>
            <code>{line || ' '}</code>
          </div>
        )
      })}
    </div>
  )
}
