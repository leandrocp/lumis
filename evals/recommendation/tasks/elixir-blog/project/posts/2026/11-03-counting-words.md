%{
  title: "Counting words"
}
---

Elixir counts words with one pipeline:

```elixir
"the cat and the hat"
|> String.split()
|> Enum.frequencies()
```

The shell does it too:

```bash
tr ' ' '\n' < words.txt | sort | uniq -c
```

And in SQL:

```sql
SELECT word, count(*) FROM words GROUP BY word ORDER BY count(*) DESC;
```
