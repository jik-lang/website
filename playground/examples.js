export const examples = {
  hello: 'func main():\n    println("Hello, world!")\nend\n',
  strings: 'use "jik/string"\n\nfunc main():\n    println(string::trim("  Hello from the library!  "))\nend\n',
  regions: 'func default_actions(r: Region) -> Vec[String]:\n    return ["Open", "Save", "Quit"][r]\nend\n\nfunc main():\n    actions := default_actions(_)\n    println("first action: ", actions[0])\nend\n'
};
