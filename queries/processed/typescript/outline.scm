; This file is auto-generated. Do not edit.
; `@definition.<kind>` covers a whole definition and `@name` is its name, as in
; Tree-sitter's tags.scm. Two patterns may capture one `@name`: the wider
; definition is kept.

[
  (function_declaration
    name: (_) @name)
  (generator_function_declaration
    name: (_) @name)
  (function_signature
    name: (_) @name)
  (function_expression
    name: (_) @name)
  (generator_function
    name: (_) @name)
] @definition.function

; A function or class without a name of its own takes the one it is assigned to.
(variable_declarator
  name: (identifier) @name
  value: [
    (arrow_function)
    (function_expression
      !name)
    (generator_function
      !name)
  ]) @definition.function

(assignment_expression
  left: [
    (identifier) @name
    (member_expression
      property: (_) @name)
  ]
  right: [
    (arrow_function)
    (function_expression
      !name)
    (generator_function
      !name)
  ]) @definition.function

(variable_declarator
  name: (identifier) @name
  value: (class
    !name)) @definition.class

[
  (method_definition
    name: (_) @name)
  (method_signature
    name: (_) @name)
  (abstract_method_signature
    name: (_) @name)
] @definition.method

(public_field_definition
  name: (_) @name
  value: [
    (arrow_function)
    (function_expression
      !name)
    (generator_function
      !name)
  ]) @definition.method

(pair
  key: (_) @name
  value: [
    (arrow_function)
    (function_expression
      !name)
    (generator_function
      !name)
  ]) @definition.method

[
  (class_declaration
    name: (_) @name)
  (abstract_class_declaration
    name: (_) @name)
  (class
    name: (_) @name)
] @definition.class

; A method's decorators are its siblings, and an exported class's belong to the
; export statement.
(class_body
  (decorator)+ @definition.method
  .
  (method_definition
    name: (_) @name) @definition.method)

(export_statement
  (decorator)
  declaration: [
    (class_declaration
      name: (_) @name)
    (abstract_class_declaration
      name: (_) @name)
  ]) @definition.class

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