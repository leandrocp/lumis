; This file is auto-generated. Do not edit.
; inherits: typescript
; inherits: ecma
; `@definition.<kind>` covers a whole definition and `@name` is its name, as in
; Tree-sitter's tags.scm. Two patterns may capture one `@name`: the wider
; definition is kept, and the earlier pattern of two that cover the same source.
; `@ignore` on a name leaves it out.

[
  (function_declaration
    name: (_) @name)
  (generator_function_declaration
    name: (_) @name)
  (function_expression
    name: (_) @name)
  (generator_function
    name: (_) @name)
] @definition.function

; A function or class takes the name it is assigned to, and not its own.
(variable_declarator
  name: (identifier) @name
  value: [
    (arrow_function)
    (function_expression)
    (generator_function)
    (parenthesized_expression
      [
        (arrow_function)
        (function_expression)
        (generator_function)
      ])
  ]) @definition.function

(assignment_expression
  left: [
    (identifier) @name
    (member_expression
      property: (_) @name)
  ]
  right: [
    (arrow_function)
    (function_expression)
    (generator_function)
    (parenthesized_expression
      [
        (arrow_function)
        (function_expression)
        (generator_function)
      ])
  ]) @definition.function

[
  (variable_declarator
    name: (identifier) @name
    value: [
      (class)
      (parenthesized_expression
        (class))
    ])
  (assignment_expression
    left: [
      (identifier) @name
      (member_expression
        property: (_) @name)
    ]
    right: [
      (class)
      (parenthesized_expression
        (class))
    ])
  (pair
    key: (_) @name
    value: [
      (class)
      (parenthesized_expression
        (class))
    ])
] @definition.class

[
  (variable_declarator
    name: (identifier)
    value: [
      (_
        name: (_) @ignore)
      (parenthesized_expression
        (_
          name: (_) @ignore))
    ])
  (pair
    value: [
      (_
        name: (_) @ignore)
      (parenthesized_expression
        (_
          name: (_) @ignore))
    ])
]

(assignment_expression
  left: [
    (identifier) @_target
    (member_expression
      property: (_) @_target)
    (member_expression
      object: (_) @_object
      property: (_) @_exports)
  ]
  right: [
    (_
      name: (_) @ignore)
    (parenthesized_expression
      (_
        name: (_) @ignore))
  ]
  (#not-eq? @_target "exports")
  (#not-eq? @_object "module")
  (#eq? @_exports "exports"))

; An assignment to a property takes the property's name. `module.exports` names
; the module's export and not a member, so it keeps its full text. A function or
; class assigned to it or to `exports` keeps a name of its own.
(assignment_expression
  left: (member_expression
    object: (identifier) @_object
    property: (_) @ignore) @name
  right: [
    (arrow_function)
    (function_expression
      !name)
    (generator_function
      !name)
    (parenthesized_expression
      [
        (arrow_function)
        (function_expression
          !name)
        (generator_function
          !name)
      ])
  ]
  (#eq? @_object "module")
  (#eq? @ignore "exports")) @definition.function

(assignment_expression
  left: (member_expression
    object: (identifier) @_object
    property: (_) @ignore) @name
  right: [
    (class
      !name)
    (parenthesized_expression
      (class
        !name))
  ]
  (#eq? @_object "module")
  (#eq? @ignore "exports")) @definition.class

(assignment_expression
  left: (member_expression
    object: (identifier) @_object
    property: (_) @ignore)
  (#eq? @_object "module")
  (#eq? @ignore "exports"))

(assignment_expression
  left: (identifier) @ignore
  right: [
    (_
      name: (_))
    (parenthesized_expression
      (_
        name: (_)))
  ]
  (#eq? @ignore "exports"))

; A default export without a name is called what an import calls it.
(export_statement
  "default" @name
  value: [
    (arrow_function)
    (function_expression
      !name)
    (generator_function
      !name)
    (parenthesized_expression
      [
        (arrow_function)
        (function_expression
          !name)
        (generator_function
          !name)
      ])
  ]) @definition.function

(export_statement
  "default" @name
  value: [
    (class
      !name)
    (parenthesized_expression
      (class
        !name))
  ]) @definition.class

(method_definition
  name: (_) @name) @definition.method

(pair
  key: (_) @name
  value: [
    (arrow_function)
    (function_expression)
    (generator_function)
    (parenthesized_expression
      [
        (arrow_function)
        (function_expression)
        (generator_function)
      ])
  ]) @definition.method

[
  (class_declaration
    name: (_) @name)
  (class
    name: (_) @name)
] @definition.class

; The decorators of an exported class belong to the export statement.
(export_statement
  (decorator)
  declaration: (class_declaration
    name: (_) @name)) @definition.class

; Variables outside every function and block.
(program
  (_
    (variable_declarator
      name: (identifier) @name) @definition.variable))

(export_statement
  declaration: (_
    (variable_declarator
      name: (identifier) @name) @definition.variable))

; What stands on the lines above a definition and is about it.
(comment) @doc

(function_signature
  name: (_) @name) @definition.function

[
  (method_signature
    name: (_) @name)
  (abstract_method_signature
    name: (_) @name)
] @definition.method

(public_field_definition
  name: (_) @name
  value: [
    (arrow_function)
    (function_expression)
    (generator_function)
    (parenthesized_expression
      [
        (arrow_function)
        (function_expression)
        (generator_function)
      ])
  ]) @definition.method

(public_field_definition
  name: (_) @name
  value: [
    (class)
    (parenthesized_expression
      (class))
  ]) @definition.class

(public_field_definition
  value: [
    (_
      name: (_) @ignore)
    (parenthesized_expression
      (_
        name: (_) @ignore))
  ])

(abstract_class_declaration
  name: (_) @name) @definition.class

; A method's decorators are its siblings, and so are the comments among them.
(class_body
  (decorator) @definition.method
  .
  [
    (decorator) @definition.method
    (comment)
  ]*
  .
  (method_definition
    name: (_) @name) @definition.method)

(export_statement
  (decorator)
  declaration: (abstract_class_declaration
    name: (_) @name)) @definition.class

(interface_declaration
  name: (_) @name) @definition.interface

(enum_declaration
  name: (_) @name) @definition.enum

(type_alias_declaration
  name: (_) @name) @definition.type

[
  (internal_module
    name: (_) @name)
  (module
    name: (_) @name)
] @definition.module

; Variables in a namespace and after `declare`.
[
  (internal_module
    body: (statement_block
      (_
        (variable_declarator
          name: (identifier) @name) @definition.variable)))
  (module
    body: (statement_block
      (_
        (variable_declarator
          name: (identifier) @name) @definition.variable)))
  (ambient_declaration
    (statement_block
      (_
        (variable_declarator
          name: (identifier) @name) @definition.variable)))
  (ambient_declaration
    (_
      (variable_declarator
        name: (identifier) @name) @definition.variable))
]
