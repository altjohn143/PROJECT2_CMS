import js from '@eslint/js'
import tseslint from 'typescript-eslint'
export default [{ignores:['dist/**','node_modules/**','tsconfig.tsbuildinfo']},js.configs.recommended,...tseslint.configs.recommended,{rules:{'@typescript-eslint/no-explicit-any':'off','@typescript-eslint/no-unsafe-function-type':'off','@typescript-eslint/no-unused-vars':['error',{argsIgnorePattern:'^(_|user$)'}]}}]
