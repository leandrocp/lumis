; This file is auto-generated. Do not edit.
[
  (class_declaration
    name: (_) @name)
  (record_declaration
    name: (_) @name)
] @definition.class

(enum_declaration
  name: (_) @name) @definition.enum

[
  (interface_declaration
    name: (_) @name)
  (annotation_type_declaration
    name: (_) @name)
] @definition.interface

[
  (method_declaration
    name: (_) @name)
  (constructor_declaration
    name: (_) @name)
  (compact_constructor_declaration
    name: (_) @name)
  (annotation_type_element_declaration
    name: (_) @name)
] @definition.method

; A constant of an interface. A field of a class belongs to the class.
(constant_declaration
  declarator: (variable_declarator
    name: (identifier) @name) @definition.constant)

; A constant with a body encloses the methods it overrides.
(enum_constant
  name: (_) @name
  body: (_)) @definition.constant

(module_declaration
  name: (_) @name) @definition.module

; What stands on the lines above a definition and is about it.
[
  (line_comment)
  (block_comment)
] @doc