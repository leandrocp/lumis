; This file is auto-generated. Do not edit.
(function_declaration
  name: (_) @name) @definition.function

; A method is not inside its receiver's type, which can be in another file.
; gofmt keeps the parentheses of `*(T)` and removes all others.
(method_declaration
  receiver: (parameter_list
    (parameter_declaration
      type: [
        (type_identifier) @container
        (generic_type
          type: (type_identifier) @container)
        (pointer_type
          [
            (type_identifier) @container
            (generic_type
              type: (type_identifier) @container)
            (parenthesized_type
              (type_identifier) @container)
          ])
      ]))
  name: (_) @name) @definition.method

[
  (method_declaration
    name: (_) @name)
  (method_elem
    name: (_) @name)
] @definition.method

(type_spec
  name: (_) @name
  type: (struct_type)) @definition.struct

(type_spec
  name: (_) @name
  type: (interface_type)) @definition.interface

[
  (type_spec
    name: (_) @name)
  (type_alias
    name: (_) @name)
] @definition.type

; Constants and variables of the package.
(source_file
  (const_declaration
    (const_spec
      name: (identifier) @name) @definition.constant))

(source_file
  (var_declaration
    [
      (var_spec
        .
        name: (identifier) @name
        value: (expression_list
          (func_literal))) @definition.function
      (var_spec_list
        (var_spec
          .
          name: (identifier) @name
          value: (expression_list
            (func_literal))) @definition.function)
    ]))

(source_file
  (var_declaration
    [
      (var_spec
        name: (identifier) @name) @definition.variable
      (var_spec_list
        (var_spec
          name: (identifier) @name) @definition.variable)
    ]))

; `var a, b = f()` has no one name.
[
  (const_spec
    name: (identifier) @ignore
    ",")
  (const_spec
    ","
    name: (identifier) @ignore)
  (var_spec
    name: (identifier) @ignore
    ",")
  (var_spec
    ","
    name: (identifier) @ignore)
]

; The blank identifier is not a name.
(_
  name: (_) @ignore
  (#eq? @ignore "_"))

; What stands on the lines above a definition and is about it.
(comment) @doc