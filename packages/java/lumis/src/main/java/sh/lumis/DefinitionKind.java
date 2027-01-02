package sh.lumis;

/** What a {@link Definition} defines. */
public enum DefinitionKind {
    CLASS("class"),
    /** A value the language itself calls a constant, such as a Go {@code const}. */
    CONSTANT("constant"),
    ENUM("enum"),
    /** A function, or a macro that is called like one. */
    FUNCTION("function"),
    /** An implementation of a type or an interface, such as a Rust {@code impl}. */
    IMPL("impl"),
    /** An interface, a trait or a protocol. */
    INTERFACE("interface"),
    /** A function that belongs to a type, an implementation or an object. */
    METHOD("method"),
    /** A namespace or a module. */
    MODULE("module"),
    /** A struct or a union. */
    STRUCT("struct"),
    /** A type alias, or a named type that no other kind describes. */
    TYPE("type"),
    /** A variable declared outside every function. */
    VARIABLE("variable"),
    /** A kind this version of Lumis has no name for. */
    UNKNOWN("unknown");

    private final String value;

    DefinitionKind(String value) {
        this.value = value;
    }

    /** The kind's name in every Lumis runtime, such as {@code "function"}. */
    public String value() {
        return value;
    }

    static DefinitionKind of(String value) {
        for (var kind : values()) {
            if (kind.value.equals(value)) {
                return kind;
            }
        }
        return UNKNOWN;
    }
}
