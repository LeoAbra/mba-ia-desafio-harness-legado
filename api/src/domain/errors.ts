// Erro de regra de negócio. Os serviços lançam AppError; a camada http traduz para
// {"error": code, "message": message} com o status indicado. Assim os serviços não conhecem o Express.
export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}
