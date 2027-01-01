; This file is auto-generated. Do not edit.
(function_declaration
  name: (_) @name) @definition.function

; A method is not inside its receiver's type, so its path is its name alone.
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