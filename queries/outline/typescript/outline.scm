; inherits: ecma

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
  value: (class)) @definition.class

(public_field_definition
  value: [
    (_
      name: (_) @ignore)
    (parenthesized_expression
      [
        (function_expression
          name: (_) @ignore)
        (generator_function
          name: (_) @ignore)
      ])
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
