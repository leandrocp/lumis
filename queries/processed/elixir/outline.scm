; This file is auto-generated. Do not edit.
(call
  target: (identifier) @_keyword
  (arguments
    .
    [
      (alias)
      (atom)
      (dot)
    ] @name)
  (#eq? @_keyword "defmodule")) @definition.module

(call
  target: (identifier) @_keyword
  (arguments
    .
    [
      (alias)
      (atom)
      (dot)
    ] @name)
  (#eq? @_keyword "defprotocol")) @definition.interface

; Named for the protocol. The type after `for:` can be a list, or left out.
(call
  target: (identifier) @_keyword
  (arguments
    .
    [
      (alias)
      (atom)
      (dot)
    ] @name)
  (#eq? @_keyword "defimpl")) @definition.impl

(call
  target: (identifier) @_keyword
  (arguments
    .
    [
      (identifier) @name
      (call
        target: (identifier) @name)
      (binary_operator
        left: [
          (identifier) @name
          (call
            target: (identifier) @name)
        ]
        operator: "when")
    ])
  (#any-of? @_keyword
    "def" "defp" "defmacro" "defmacrop" "defguard" "defguardp" "defdelegate" "defn" "defnp")
  ; `def unquote(name)(x)` has no name until it runs.
  (#not-eq? @name "unquote")) @definition.function

; An operator is the name of the function that defines it.
(call
  target: (identifier) @_keyword
  (arguments
    .
    [
      (binary_operator
        operator: _ @name)
      (unary_operator
        operator: _ @name)
      (binary_operator
        left: [
          (binary_operator
            operator: _ @name)
          (unary_operator
            operator: _ @name)
        ]
        operator: "when")
    ])
  (#any-of? @_keyword
    "def" "defp" "defmacro" "defmacrop" "defguard" "defguardp" "defdelegate" "defn" "defnp")
  (#not-any-of? @name "when" "//")) @definition.function

(unary_operator
  operator: "@"
  operand: (call
    target: (identifier) @_keyword
    (arguments
      .
      (binary_operator
        left: [
          (identifier) @name
          (call
            target: (identifier) @name)
        ]
        operator: "::")))
  (#any-of? @_keyword "type" "typep" "opaque")
  (#not-eq? @name "unquote")) @definition.type

; Module attributes, without those that Elixir, Mix or ExUnit read.
(call
  target: (identifier) @_keyword
  (do_block
    (unary_operator
      operator: "@"
      operand: (call
        target: (identifier) @name
        (arguments
          (_)))
      (#not-any-of? @name
        "after_compile" "after_verify" "before_compile" "behaviour" "callback" "compile"
        "deprecated" "derive" "describetag" "dialyzer" "doc" "enforce_keys" "external_resource"
        "fallback_to_any" "file" "impl" "macrocallback" "moduledoc" "moduletag" "nifs" "on_definition"
        "on_load" "opaque" "optional_callbacks" "shortdoc" "spec" "tag" "type" "typedoc" "typep"
        "undefined_impl_description" "vsn")) @definition.constant)
  (#any-of? @_keyword "defmodule" "defprotocol" "defimpl"))

; What ExUnit compiles to a function, and the group it is in. A name that
; `#{}` completes has no value until the module compiles, and one with an escape
; is several nodes, which one capture cannot hold.
(call
  target: (identifier) @_keyword
  (arguments
    .
    (string
      quoted_start: "\""
      .
      (quoted_content) @name
      .))
  (do_block)
  (#eq? @_keyword "describe")) @definition.module

(call
  target: (identifier) @_keyword
  (arguments
    .
    (string
      quoted_start: "\""
      .
      (quoted_content) @name
      .))
  (do_block)
  (#eq? @_keyword "test")) @definition.function

; What stands on the lines above a definition and is about it.
(comment) @doc

(unary_operator
  operator: "@"
  operand: (call
    target: (identifier) @_keyword)
  (#any-of? @_keyword "deprecated" "doc" "impl" "spec" "tag" "typedoc")) @doc