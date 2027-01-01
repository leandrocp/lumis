; This file is auto-generated. Do not edit.
; An item's attributes are its siblings, and so are the comments among them. The
; item is the last capture of its match, so the match takes the item's kind.

; A function in an `impl` or a trait is a method. These come first, because the
; pattern below also finds it and covers the same source.
(_
  [
    "impl"
    "trait"
  ]
  body: (declaration_list
    (attribute_item) @definition.method
    .
    [
      (attribute_item) @definition.method
      (line_comment)
      (block_comment)
    ]*
    .
    [
      (function_item
        name: (_) @name)
      (function_signature_item
        name: (_) @name)
    ] @definition.method))

(_
  [
    "impl"
    "trait"
  ]
  body: (declaration_list
    [
      (function_item
        name: (_) @name)
      (function_signature_item
        name: (_) @name)
    ] @definition.method))

; An `impl` is named for its type, without the type's path and arguments.
(
  [
    (attribute_item) @definition.type
    (line_comment)
    (block_comment)
  ]*
  .
  [
    (function_item
      name: (_) @name) @definition.function
    (function_signature_item
      name: (_) @name) @definition.function
    (macro_definition
      name: (_) @name) @definition.function
    (struct_item
      name: (_) @name) @definition.struct
    (union_item
      name: (_) @name) @definition.struct
    (enum_item
      name: (_) @name) @definition.enum
    (trait_item
      name: (_) @name) @definition.interface
    (type_item
      name: (_) @name) @definition.type
    (associated_type
      name: (_) @name) @definition.type
    (const_item
      name: (_) @name) @definition.constant
    (static_item
      name: (_) @name) @definition.variable
    (mod_item
      name: (_) @name
      body: (_)) @definition.module
    (impl_item
      type: [
        (type_identifier) @name
        (scoped_type_identifier
          name: (_) @name)
        (generic_type
          type: [
            (type_identifier) @name
            (scoped_type_identifier
              name: (_) @name)
          ])
        (array_type) @name
        (bounded_type) @name
        (dynamic_type) @name
        (function_type) @name
        (macro_invocation) @name
        (never_type) @name
        (pointer_type) @name
        (primitive_type) @name
        (reference_type) @name
        (tuple_type) @name
        (unit_type) @name
      ]) @definition.impl
  ])

; Constants and statics inside a function are its own.
(block
  [
    (const_item
      name: (_) @ignore)
    (static_item
      name: (_) @ignore)
  ])

; `const _` has no name.
(const_item
  name: (_) @ignore
  (#eq? @ignore "_"))

; What stands on the lines above a definition and is about it. `//!` and `/*!`
; are about what they are in.
[
  (line_comment
    !inner)
  (block_comment
    !inner)
] @doc