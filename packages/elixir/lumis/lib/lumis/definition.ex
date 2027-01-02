defmodule Lumis.Definition do
  @moduledoc """
  One named definition in a source, as `Lumis.outline/2` lists them.
  """

  defstruct [
    :name,
    :name_range,
    :kind,
    :range,
    :lines,
    :doc_lines,
    :parent,
    :container,
    has_error: false
  ]

  @typedoc """
  A byte range into the source, its end exclusive. `binary_part(source, start,
  stop - start)` is the text it covers.
  """
  @type byte_range :: {start :: non_neg_integer(), stop :: non_neg_integer()}

  @typedoc """
  What a definition is. `:unknown` is a kind that this version of Lumis has no
  name for, which an updated `lumis_queries` can bring.
  """
  @type kind ::
          :class
          | :constant
          | :enum
          | :function
          | :impl
          | :interface
          | :method
          | :module
          | :struct
          | :type
          | :variable
          | :unknown

  @typedoc """
  - `:name` - the name as the source spells it, such as `load`.
  - `:name_range` - the bytes the name covers.
  - `:kind` - what the definition is.
  - `:range` - the bytes the whole definition covers.
  - `:lines` - the 1-based lines the whole definition covers.
  - `:doc_lines` - the lines directly above `:lines` that hold its comments, or its attributes in Elixir, and `nil` without any.
  - `:parent` - the index in the list of the definition around it, or `nil`.
  - `:container` - the type a definition belongs to when it is declared outside that type, as a Go method is, and `nil` otherwise.
  - `:has_error` - whether the definition contains a syntax error. Its range is then a guess.
  """
  @type t :: %__MODULE__{
          name: String.t(),
          name_range: byte_range(),
          kind: kind(),
          range: byte_range(),
          lines: Range.t(pos_integer(), pos_integer()),
          doc_lines: Range.t(pos_integer(), pos_integer()) | nil,
          parent: non_neg_integer() | nil,
          container: String.t() | nil,
          has_error: boolean()
        }
end
